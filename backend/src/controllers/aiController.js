const db = require('../config/database');
const aiValidationService = require('../services/aiValidationService');
const { isOpenRouterConfigured, OPENROUTER_API_KEY, OPENROUTER_API_URL, DEFAULT_MODEL } = require('../config/aiClient');
const { processAIValidation } = require('./documentController');
const { t } = require('../utils/i18n');

/**
 * Trigger or re-run AI validation for a specific document
 */
async function triggerAIValidation(req, res, next) {
  try {
    const { documentId } = req.params;

    const docQuery = `
      SELECT rd.*, dt.name AS document_type_name, sr.customer_id, sr.id AS request_id,
             u.full_name AS customer_name, s.name AS service_name
      FROM request_documents rd
      JOIN document_types dt ON dt.id = rd.document_type_id
      JOIN service_requests sr ON sr.id = rd.request_id
      JOIN customers c ON c.id = sr.customer_id
      JOIN users u ON u.id = c.user_id
      JOIN services s ON s.id = sr.service_id
      WHERE rd.id = $1
    `;
    const docRes = await db.query(docQuery, [documentId]);

    if (docRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'ডকুমেন্ট পাওয়া যায়নি।', 'Document not found.') });
    }

    const doc = docRes.rows[0];

    // Authorization
    if (req.user.role === 'CUSTOMER' && doc.customer_id !== req.user.customer_id) {
      return res.status(403).json({ success: false, message: t(req, 'অ্যাক্সেস অস্বীকৃত।', 'Access denied.') });
    }

    // Set status to Processing
    await db.query(`UPDATE request_documents SET ai_validation_status = 'Processing' WHERE id = $1`, [documentId]);

    // Process AI
    await processAIValidation(doc.id, doc.document_type_name, doc.secure_url, doc.mime_type, doc.original_file_name, {
      requestId: doc.request_id,
      userId: req.user.id,
      customerName: doc.customer_name,
      serviceName: doc.service_name,
    });

    // Fetch newly recorded validation
    const valRes = await db.query(
      `SELECT * FROM ai_validations WHERE request_document_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [documentId]
    );

    res.json({
      success: true,
      message: t(req, 'AI যাচাইকরণ সফলভাবে সম্পন্ন হয়েছে।', 'AI validation completed successfully.'),
      validation: valRes.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Get AI validation results for a document
 */
async function getDocumentAIResults(req, res, next) {
  try {
    const { documentId } = req.params;

    const query = `
      SELECT av.*, rd.original_file_name, rd.verification_status, rd.ai_validation_status,
             dt.name AS document_type_name, sr.customer_id
      FROM ai_validations av
      JOIN request_documents rd ON rd.id = av.request_document_id
      JOIN document_types dt ON dt.id = rd.document_type_id
      JOIN service_requests sr ON sr.id = rd.request_id
      WHERE av.request_document_id = $1
      ORDER BY av.created_at DESC
    `;
    const result = await db.query(query, [documentId]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: t(req, 'এই ডকুমেন্টের কোনো AI যাচাইকরণ রেকর্ড পাওয়া যায়নি।', 'No AI validation records found for this document.'),
      });
    }

    const firstRow = result.rows[0];
    if (req.user.role === 'CUSTOMER' && firstRow.customer_id !== req.user.customer_id) {
      return res.status(403).json({ success: false, message: t(req, 'অ্যাক্সেস অস্বীকৃত।', 'Access denied.') });
    }

    res.json({
      success: true,
      validations: result.rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Get AI-generated summary of the entire request
 */
async function getRequestAISummary(req, res, next) {
  try {
    const { requestId } = req.params;

    const reqRes = await db.query(
      `SELECT sr.*, s.name AS service_name, u.full_name AS customer_name
       FROM service_requests sr
       JOIN services s ON s.id = sr.service_id
       JOIN customers c ON c.id = sr.customer_id
       JOIN users u ON u.id = c.user_id
       WHERE sr.id = $1`,
      [requestId]
    );

    if (reqRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'সার্ভিস রিকোয়েস্টটি পাওয়া যায়নি।', 'Service request not found.') });
    }

    const requestDetails = reqRes.rows[0];

    const docRes = await db.query(
      `SELECT rd.*, dt.name AS document_type_name
       FROM request_documents rd
       JOIN document_types dt ON dt.id = rd.document_type_id
       WHERE rd.request_id = $1`,
      [requestId]
    );

    const summary = await aiValidationService.generateRequestSummary(requestDetails, docRes.rows);

    res.json({
      success: true,
      summary,
    });
  } catch (err) {
    next(err);
  }
}

const SERVICES_CACHE_TTL_MS = 60 * 1000;
let cachedServicesSnapshot = null;
let cachedServicesAt = 0;

const DEFAULT_SERVICES_CATALOG = [
  { service_code: 'ACC_OPEN', name: 'Smart Savings Account Opening', category: 'Accounts', processing_time_days: 2 },
  { service_code: 'SMART_CURRENT', name: 'Smart Current Account Opening', category: 'Accounts', processing_time_days: 2 },
  { service_code: 'SMART_RETAIL', name: 'Smart Personal Retail Account', category: 'Accounts', processing_time_days: 2 },
  { service_code: 'SMART_50PLUS', name: 'Smart 50 & Plus Savings Account', category: 'Accounts', processing_time_days: 2 },
  { service_code: 'ACC_UPDATE', name: 'Account Information Update', category: 'Accounts', processing_time_days: 1 },
  { service_code: 'CARD_NEW', name: 'Debit/Credit Card Request', category: 'Cards', processing_time_days: 3 },
  { service_code: 'CARD_REPLACE', name: 'Debit Card Re-issue / Replacement', category: 'Cards', processing_time_days: 2 },
  { service_code: 'CARD_AND_CHEQUE', name: 'Card Re-issue & Cheque Book Bundle', category: 'Cards', processing_time_days: 3 },
  { service_code: 'CARD_ACTIVATE', name: 'Blocked Card Activation Request', category: 'Cards', processing_time_days: 1 },
  { service_code: 'CARD_RENEW', name: 'Debit Card 5-Year Renewal Request', category: 'Cards', processing_time_days: 2 },
  { service_code: 'CHEQUE_BOOK', name: 'Cheque Book Request', category: 'Accounts', processing_time_days: 2 },
  { service_code: 'NET_BANKING', name: 'Internet Banking Activation', category: 'Digital Banking', processing_time_days: 1 },
  { service_code: 'MOBILE_BANKING', name: 'Mobile Banking Service Request', category: 'Digital Banking', processing_time_days: 1 },
  { service_code: 'LOAN_INQUIRY', name: 'Loan Service Inquiry', category: 'Loans', processing_time_days: 4 },
  { service_code: 'KYC_VERIFY', name: 'KYC / Document Verification', category: 'Compliance', processing_time_days: 2 },
  { service_code: 'FUND_TRANSFER_QUERY', name: 'Fund Transfer Query', category: 'Payments', processing_time_days: 2 },
];

/**
 * Fetches active services from DB with a 60s cache so AI stays aligned with catalog updates.
 */
async function getActiveServicesSnapshot() {
  const now = Date.now();
  if (cachedServicesSnapshot && now - cachedServicesAt < SERVICES_CACHE_TTL_MS) {
    return cachedServicesSnapshot;
  }
  try {
    const res = await db.query(
      `SELECT service_code, name, category, processing_time_days
       FROM services
       WHERE is_active = TRUE
       ORDER BY id ASC`
    );
    if (res.rows.length > 0) {
      cachedServicesSnapshot = res.rows;
      cachedServicesAt = now;
      return cachedServicesSnapshot;
    }
  } catch (err) {
    console.warn('[AI Catalog] Using built-in services fallback:', err.message);
  }
  return DEFAULT_SERVICES_CATALOG;
}

/**
 * Resolves response language ('bn' | 'en') while recording whether the user wrote Romanized Banglish.
 * Avoids broken Romanized Banglish outputs by replying in natural Bengali when the UI toggle is 'bn'.
 */
function resolveChatLanguage(message, uiLang = 'bn') {
  const msg = String(message || '').trim();
  const hasBanglaScript = /[\u0980-\u09FF]/.test(msg);
  const banglishRe = /\b(ei|aikhane|ekhane|ki|ki\s+ki|kisu|kichu|bepare|theke|diye|diya|niye|kivabe|kibhabe|kemne|keno|koto|kothay|kobe|kokhon|lagbe|lage|parbo|parbe|parben|korbo|korte|korle|korar|kora|chai|chay|taka|tk|nibo|nite|hoile|hole|hoy|houya|hobe|bosor|bochor|boyos|boyosh|meyad|pathabo|pathate|pathano|tulbo|tulte|tola|joma|bondho|khola|kholar|khulbo|khulbe|harai|harie|hariye|churi|ache|ase|nai|nei|debo|dibo|amar|amader|apnar|apni|bohi|boi|asche|asbe|jacche|hocche|hoise|holo|bujhso|janaben|bolo|bolun|kagoj|kagojpotro|dorkar|somossa|shomossa|ovijog|niyom|niom|kina|naki|ekta|ekhon|bhalo|valo|sob|shob|bistarito|hishab|kenakata|vule|bhule|gele|thakle|thake|jay|jai|somporke|shomporke|subidha|suvidha|dao|deo)\b/i;
  const isBanglish = banglishRe.test(msg);

  if (hasBanglaScript) {
    return { replyLang: 'bn', inputStyle: 'bn', isBanglish: false };
  }

  if (uiLang === 'en') {
    return { replyLang: 'en', inputStyle: isBanglish ? 'banglish' : 'en', isBanglish };
  }

  if (isBanglish) {
    return { replyLang: 'bn', inputStyle: 'banglish', isBanglish: true };
  }

  const tokens = msg.split(/\s+/).filter(Boolean);
  if (tokens.length <= 3 && /^(hi|hello|hey|help|ok|thanks|thank\s+you)$/i.test(msg)) {
    return { replyLang: 'bn', inputStyle: 'en', isBanglish: false };
  }

  return { replyLang: 'en', inputStyle: 'en', isBanglish: false };
}

/**
 * Extracts all matched banking topics plus distinct domain buckets so multi-topic prompts scale properly.
 */
function detectTopics(m) {
  const topics = [];
  const add = (key) => {
    if (!topics.includes(key)) topics.push(key);
  };

  if (/(কী\s*কী\s*(সেবা|সার্ভিস|সুবিধা|ফিচার|ফ্যাসিলিটি)|কি\s*কি\s*(সেবা|সার্ভিস|সুবিধা|ফিচার|ফ্যাসিলিটি)|সব\s*(সেবা|সার্ভিস|সুবিধা)|ki\s+ki\s*(service|services|facility|facilities|feature|ache|suvidha|subidha)|what\s+(services|facilities|features)|all\s+(services|facilities|features)|portal\s+(services|features|facilities)|project.*(service|facilit)|aikhane\s+ki\s+ki)/i.test(m)) {
    add('OVERVIEW');
  }
  if (/(interbank|inter-bank|partner\s*bank|other\s*bank|npsb|beftn|rtgs|sonali|brac|dbbl|dutch|islami|city\s*bank|eastern|\bebl\b|ইন্টার.?ব্যাংক|অন্য\s*ব্যাংক|পার্টনার\s*ব্যাংক|onno\s*bank)/i.test(m)) {
    add('INTERBANK');
  }
  if (/(ecommerce|e-commerce|smartmart|\bshop\b|shopping|kenakata|কেনাকাটা|ই-কমার্স|ইকমার্স|শপিং|receipt|রিসিট)/i.test(m)) {
    add('ECOMMERCE');
  }
  if (/(recovery\s*pin|forgot\s*pin|set\s*pin|change\s*pin|\bpin\b|পিন\s*ভুলে|পিন\s*সেট|পিন\s*রিকভারি|কার্ডের\s*পিন|কার্ড\s*পিন)/i.test(m)) {
    add('CARD_PIN');
  }
  if (/(block|lost|stolen|harai|harie|hariye|churi|reactivate|activate\s*card|হারিয়ে|হারালে|চুরি|ব্লক|অ্যাক্টিভ|সক্রিয়)/i.test(m)) {
    add('CARD_BLOCK_ACTIVATE');
  }
  if (/(re-?issue|replace|replacement|renew|renewal|\bcvc\b|annual\s*(fee|charge)|yearly\s*(fee|charge)|690|345|5\s*(yr|yrs|year|years|bosor|bochor)|৫\s*বছর|নবায়ন|রি-ইস্যু|রিপ্লেস|বার্ষিক\s*(চার্জ|ফি))/i.test(m)) {
    add('CARD_RENEW_REISSUE');
  }
  if (/(card|debit|credit|starter\s*kit|কার্ড|ডেবিট|ক্রেডিট)/i.test(m)) {
    add('CARD_SERVICE');
  }
  if (/(cheque|check|bohi|\bboi\b|leaf|leaves|চেকবই|চেক\s*বই|চেকের\s*পাতা)/i.test(m)) {
    add('CHEQUE_BOOK');
  }
  if (/(deposit|slip|\bcdm\b|bkash|nagad|rocket|joma|টাকা\s*জমা|ডিপোজিট|স্লিপ)/i.test(m)) {
    add('DEPOSIT');
  }
  if (/(withdraw|withdrawal|cash\s*out|উত্তোলন|টাকা\s*তুল|তুলব|তুলতে|ক্যাশ\s*আউট|tulbo|tulte|tola)/i.test(m)) {
    add('WITHDRAWAL');
  }
  if (/(transfer|send\s*money|fund\s*transfer|\bp2p\b|ট্রান্সফার|পাঠা|পাঠাতে|পাঠাব|ফান্ড|pathabo|pathate|pathano)/i.test(m)) {
    add('TRANSFER');
  }
  if (/(close|closing|closure|reopen|বন্ধ|ক্লোজ|পুনরায়\s*খুল|bondho|kloj)/i.test(m)) {
    add('CLOSURE');
  }
  if (/(\bkyc\b|কেওয়াইসি|ভেরিফাই|ভেরিফিকেশন|approve|approved|অ্যাপ্রুভ)/i.test(m)) {
    add('KYC');
  }
  if (/(2fa|admin.?login|password|forgot\s*password|reset\s*password|পাসওয়ার্ড|অ্যাডমিন\s*লগইন|\blogin\b|লগইন)/i.test(m)) {
    add('AUTH_OTP');
  }
  if (/(shahaj|shombhabona|sampad|emarat|anchol|chalti|cmsme|msme|\bsme\b|loan|\brin\b|\bemi\b|লোন|ঋণ|শাহজ|সম্ভাবনা|সম্পদ|চলতি|আঁচল|ইমারত)/i.test(m)) {
    add('LOAN');
  }
  if (/(\bdps\b|\bfdr\b|ডিপিএস|এফডিআর|মেয়াদী|স্থায়ী\s*আমানত|ডিপোজিট\s*পেনশন)/i.test(m)) {
    add('DPS_FDR');
  }
  if (/(complaint|dispute|\batm\b|helpline|hotline|16218|support|অভিযোগ|সমস্যা|হেল্পলাইন|যোগাযোগ|ovijog|somossa)/i.test(m)) {
    add('COMPLAINT_SUPPORT');
  }
  if (/(\bnid\b|national\s*id|document|documents|duplicate|ন্যাশনাল|জাতীয়\s*পরিচয়পত্র|ডকুমেন্ট|কাগজ|আপলোড|ডুপ্লিকেট|kagoj)/i.test(m)) {
    add('DOCUMENTS_REG');
  }
  if (/(account|savings|current|retail|50\s*plus|student|salary|open|register|registration|অ্যাকাউন্ট|সেভিংস|কারেন্ট|খুল|খোলা|রেজিস্ট্রেশন|khola|kholar|khulbo)/i.test(m)) {
    add('ACCOUNT_OPEN');
  }
  if (/(admin|officer|ai\s*validation|audit\s*log|অ্যাডমিন|অফিসার|অডিট\s*লগ)/i.test(m)) {
    add('ADMIN_AI');
  }
  if (/(inflation|মুদ্রাস্ফীতি|মূল্যস্ফীতি|\bcib\b|\bdbr\b)/i.test(m)) {
    add('CONCEPT');
  }

  const domainMap = {
    INTERBANK: 'TRANSFER',
    CARD_PIN: 'CARD',
    CARD_BLOCK_ACTIVATE: 'CARD',
    CARD_RENEW_REISSUE: 'CARD',
    CARD_SERVICE: 'CARD',
  };
  const distinctDomains = [...new Set(topics.map((k) => domainMap[k] || k))];

  return {
    topics,
    primaryTopic: topics[0] || 'GENERAL',
    distinctDomains,
  };
}

/**
 * Classifies the structural question pattern so replies match intent directly.
 */
function classifyQuestionPattern(message, topicInfo = null) {
  const m = String(message || '').toLowerCase().trim();
  const wordCount = m.split(/\s+/).filter(Boolean).length;
  const topics = topicInfo ? topicInfo.topics : detectTopics(m).topics;

  const isGreeting = wordCount <= 3 && /^(hi|hello|hey|help|কেমন আছেন|কেমন|হ্যাল+ও|হাই|সালাম|নমস্কার)\b/i.test(m);
  if (isGreeting) return 'GREETING';

  // Distinguish action requests ("send 500 to X now") from questions ("how do I send money?")
  const isQuestionForm = /\?|^(how|what|why|when|where|can|could|is|do|does|which)\b|(কীভাবে|কিভাবে|কেন|কত|কী\s*কী|কি\s*কি|পারব|যাবে|নিয়ম|kivabe|kibhabe|keno|koto|lagbe|parbo|kina|niyom|bolo|bolun)/i.test(m);
  const asksBotToMoveMoney = !isQuestionForm &&
    /(পাঠিয়ে\s*দাও|পাঠাও|তুলে\s*দাও|উত্তোলন\s*করো|ট্রান্সফার\s*করে\s*দাও|টাকা\s*দাও|ব্যালেন্স\s*বাড়া|send\s+\d+|transfer\s+\d+|withdraw\s+\d+|deduct\s+\d+|add\s+\d+\s+to)/i.test(m);
  if (asksBotToMoveMoney) return 'TRANSACTION_EXECUTION';

  // Own-account lookup vs general feature/rule questions
  const asksOwnAccount =
    /\b(my|amar|আমাদের|আমার)\b/i.test(m) &&
    /(balance|ব্যালেন্স|taka|টাকা|kyc|কেওয়াইসি|status|স্ট্যাটাস|card|কার্ড|account|অ্যাকাউন্ট|cheque|চেক|profile|প্রোফাইল)/i.test(m);
  const asksBalanceDirectly = /(ব্যালেন্স\s*কত|কত\s*টাকা\s*আছে|balance\s*(koto|check)|check\s*balance|kyc\s*(status|অবস্থা))/i.test(m);
  const asksRulesOrFeatures = /(নিয়ম|খুল|খোলা|open|close|বন্ধ|fee|ফি|চার্জ|boyos|বয়স|\bage\b|kivabe|কীভাবে|how\s+to|transfer|পাঠা|project|service|সার্ভিস|facility|ফ্যাসিলিটি|সুবিধা|loan|লোন|fdr|dps|pin|পিন|reissue|renew|harai|হারিয়ে|ecommerce|কেনাকাটা)/i.test(m);
  if ((asksOwnAccount || asksBalanceDirectly) && !asksRulesOrFeatures) {
    return 'PERSONAL_STATUS';
  }

  if (/(\bvs\.?\b|\bversus\b|difference|compare|পার্থক্য|কোনটা\s*ভালো|তুলনা|better\s+than)/i.test(m)) {
    return 'COMPARISON';
  }

  if (topics.includes('OVERVIEW') || /(কী\s*কী\s*(সেবা|সার্ভিস|সুবিধা|ফিচার)|কি\s*কি\s*(সেবা|সার্ভিস|সুবিধা|ফিচার)|ki\s+ki\s*(service|services|facility|facilities|feature|subidha|suvidha)|what\s+(services|facilities|features)|all\s+(services|facilities))/i.test(m)) {
    return 'OVERVIEW_LIST';
  }

  if (/(document|documents|docs|checklist|papers?|কী\s*কী\s*(কাগজ|ডকুমেন্ট)|কি\s*কি\s*(কাগজ|ডকুমেন্ট)|কাগজপত্র|kagoj|kagojpotro|documents?\s+(required|needed|lagbe))/i.test(m)) {
    return 'DOCUMENT_CHECKLIST';
  }

  if (/(why|error|fail|failed|unable|can'?t|cannot|not\s+working|(?<!re-?)\bissue\b|problem|reject|rejected|হচ্ছে\s*না|যাচ্ছে\s*না|আসছে\s*না|পারছি\s*না|মিলছে\s*না|কেন|সমস্যা|বাতিল|আটকে|keno|hocche\s*na|jacche\s*na|asche\s*na|parsi\s*na|somossa|dekhay)/i.test(m)) {
    return 'TROUBLESHOOT_WHY';
  }

  const asksSpecificFact =
    /(বয়স|boyos|boyosh|\bage\b|কত|ফি|চার্জ|ভ্যাট|সর্বনিম্ন|সর্বোচ্চ|সীমা|কয়\s*দিন|কত\s*দিন|কত\s*বছর|মেয়াদ|হেল্পলাইন|নম্বর|মুনাফা|সুদ|koto|fee|fees|charge|charges|vat|cost|minimum|maximum|limit|tenure|validity|meyad|days|how\s+much|how\s+long|how\s+many|how\s+old|helpline|hotline|phone|number|email|rate|profit|interest)/i.test(m) &&
    !/(কীভাবে|কিভাবে|how\s+to|steps|process|প্রক্রিয়া|kivabe|বিস্তারিত|bistarito|সব|sob|shob|details?|তালিকা|কী\s*কী\s*সুবিধা)/i.test(m);
  if (asksSpecificFact && (topicInfo?.distinctDomains.length || 0) <= 1) {
    return 'DIRECT_FACT';
  }

  if (/^(can\s+i|could\s+i|is\s+it|is\s+there|do\s+i|does\s+|will\s+|are\s+)/i.test(m) || /(পারব\s*কি|পারবো\s*কি|যাবে\s*কি|হবে\s*কি|সম্ভব\s*কি|করা\s*যায়\s*কি|দেওয়া\s*হয়\s*কি|পরিবর্তন\s*হয়\s*কি|parbo\s*kina|jabe\s*kina|hobe\s*kina|kora\s+jabe|kora\s+jai|change\s*hoy\s*kina)/i.test(m)) {
    return 'YES_NO_RULE';
  }

  if (/(how\s+to|how\s+can\s+i|how\s+do\s+i|steps|process|procedure|কীভাবে|কিভাবে|কেমনে|নিয়ম|প্রক্রিয়া|উপায়|কোথা\s*থেকে|কোথায়|kivabe|kibhabe|kemne|niyom|niom)/i.test(m)) {
    return 'STEP_BY_STEP_HOWTO';
  }

  return 'GENERAL_OR_CONCEPT';
}

/**
 * Calibrates response length ('SHORT' | 'MEDIUM' | 'DETAILED') to user question size and breadth.
 */
function classifyQuestionScope(message, pattern, topicInfo) {
  if (pattern === 'GREETING') return 'SHORT';

  const m = String(message || '').toLowerCase().trim();
  const wordCount = m.split(/\s+/).filter(Boolean).length;

  const broadRe = /(বিস্তারিত|সবগুলো|সবকিছু|সব\s*(সেবা|সার্ভিস|সুবিধা|তথ্য|নিয়ম)|সকল|সমস্ত|পুরো|ভালোভাবে|ব্যাখ্যা|ডিটেইলস|তালিকা|কী\s*কী\s*(সেবা|সার্ভিস|সুবিধা|ফিচার)|কি\s*কি\s*(সেবা|সার্ভিস|সুবিধা|ফিচার)|ki\s+ki\s*(service|services|facility|facilities|feature|ache|suvidha|subidha)|sob\s*(kichu|service|facility|niyom|bolo|bolun)|shob|bistarito|\bdetail\b|\bdetails\b|detailed|everything|all\s+(services|facilities|features)|full\s+guide|complete\s+guide|overview|explain\s+all|proper\s+answer)/i;

  if (pattern === 'OVERVIEW_LIST' || broadRe.test(m)) {
    return 'DETAILED';
  }

  if ((topicInfo?.distinctDomains.length || 0) >= 2 && pattern !== 'YES_NO_RULE') {
    return 'DETAILED';
  }

  if (wordCount >= 22) {
    return 'DETAILED';
  }

  if (pattern === 'DIRECT_FACT' || pattern === 'YES_NO_RULE' || pattern === 'PERSONAL_STATUS') {
    return 'SHORT';
  }

  return 'MEDIUM';
}

function getPatternDirective(pattern, scope, langInfo) {
  const { replyLang, isBanglish } = langInfo;

  const scopeRules = {
    SHORT: 'RESPONSE SIZE — SHORT (1 to 2 complete natural sentences MAXIMUM): Give one complete, direct sentence stating the exact answer (age, fee, BDT amount, Yes/No, or live status) right away. Do NOT add unrelated product lists, extra loan tables, or multi-step guides.',
    MEDIUM: 'RESPONSE SIZE — MEDIUM (4 to 8 structured lines): Answer cleanly with numbered steps, compact bullets, or a brief 3-4 row comparison table strictly limited to what was asked.',
    DETAILED: 'RESPONSE SIZE — DETAILED & COMPREHENSIVE: The user asked a broad or multi-part question. Provide a thorough, well-organized multi-section guide with clear headings, structured bullets/tables, exact portal menus, fees, and rules covering EVERY topic requested.',
  };

  const patternFocus = {
    GREETING: 'Reply in 1-2 welcoming lines inviting any banking question. No filler.',
    TRANSACTION_EXECUTION: 'Polite security refusal for chat execution + exact portal menu steps.',
    PERSONAL_STATUS: 'Report ONLY the verified values from [USER CONTEXT] concisely (or tell guest to sign in at /login.html).',
    OVERVIEW_LIST: 'Organize portal services, digital facilities, cards/e-commerce, loans, and FDR/DPS cleanly by category.',
    COMPARISON: 'Use a clean bullet list or compact Markdown comparison table showing key differences.',
    DOCUMENT_CHECKLIST: 'List ONLY the required documents plus JPG/PNG/PDF size rules (5MB standard, 10MB bank statement).',
    TROUBLESHOOT_WHY: 'Check [USER CONTEXT] first (e.g. KYC status, Blocked card, Annual Fee Hold) then list top causes and exact fix steps.',
    DIRECT_FACT: 'Answer the EXACT single attribute asked (e.g., applicant age 22-65 yrs vs tenure vs exact fee/limit). Never answer loan tenure when asked applicant age!',
    YES_NO_RULE: 'Start directly with Yes/No (হ্যাঁ/না) + concise policy explanation + next action.',
    STEP_BY_STEP_HOWTO: 'Provide crisp numbered steps naming exact portal pages and buttons.',
    GENERAL_OR_CONCEPT: 'Answer proportionally to question scope without boilerplate.',
  };

  const banglishHint = isBanglish
    ? '\nBANGLISH INPUT DECODER: User wrote Romanized Bengali. Interpret precisely: boyos/boyosh = APPLICANT AGE (NOT loan tenure/business age!); bosor/bochor = years; meyad = tenure/validity; koto = how much/many; lagbe = required; parbo = can I; tola/tulte = withdraw; joma = deposit; pathano/pathate = transfer; harai/hariye = lost; kenakata = shopping; bistarito = detailed.'
    : '';

  const langRule = replyLang === 'bn'
    ? 'OUTPUT LANGUAGE: Write ONLY in clear, natural Bengali (বাংলা) using familiar English banking terms where helpful (e.g. Personal Loan, KYC, NID, FDR, DPS, PIN, OTP, BEFTN, NPSB, RTGS, BDT). Do NOT output broken Romanized Banglish.'
    : 'OUTPUT LANGUAGE: Write strictly in clear, natural English (do NOT switch to Bengali).';

  return `${scopeRules[scope] || scopeRules.MEDIUM}
PATTERN FOCUS: ${patternFocus[pattern] || patternFocus.GENERAL_OR_CONCEPT}${banglishHint}
${langRule}`;
}

function buildUserContextNote(user) {
  if (!user || user.role === 'GUEST') {
    return '[USER CONTEXT]: Guest visitor (not logged in). For personal balance/KYC/status questions, tell them to log in at /login.html first.';
  }
  if (user.role === 'ADMIN') {
    return `[USER CONTEXT]: Logged-in Bank Officer/Admin (${user.full_name}, Staff Ref: ${user.staff_reference || 'N/A'}, Department: ${user.department || 'Operations'}).`;
  }
  const bal = Number(user.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `[USER CONTEXT]: Logged-in Customer (${user.full_name}), A/C: ${user.account_number || 'Pending'}, Type: ${user.account_type || 'Savings'}, Balance: BDT ${bal}, KYC Status: ${user.kyc_status || 'Pending'}${user.kyc_rejection_reason ? ` (Rejection reason: ${user.kyc_rejection_reason})` : ''}, Account Status: ${user.account_operational_status || 'Restricted'}, Debit Card: ${user.card_status || 'Not Issued'}, Card PIN Set: ${user.card_pin_hash ? 'Yes' : 'No'}, Annual Card Fee Hold (BDT 690 due): ${user.card_annual_fee_hold ? 'YES (card purchases blocked until BDT 690 deposited)' : 'No'}, Cheque Leaves Remaining: ${user.cheque_book_leaves_remaining ?? 0}.`;
}

/**
 * Builds the system prompt grounded in live portal catalog services and exact project rules.
 */
function buildBankingSystemPrompt({ servicesList, userContextNote, patternDirective }) {
  const servicesCatalogText = servicesList
    .map((s) => `${s.service_code} (${s.name} [${s.category}], ~${s.processing_time_days}d)`)
    .join('; ');

  return `You are the official Smart Banking AI Assistant for **Smart Banking PLC Bangladesh** (Smart Banking Service Request Portal).
Follow every factual rule strictly, match response depth to QUESTION SCOPE, and NEVER confuse applicant age with loan tenure.

1. LIVE PORTAL SERVICE CATALOG (via /customer/services.html & /customer/service-request.html):
${servicesCatalogText}

2. PORTAL DIGITAL BANKING FACILITIES & EXACT RULES:
- Registration & Account Opening (/register.html): Smart Savings minimum initial deposit = BDT 500. Email, Phone Number, and NID are ALL mandatory, must be globally unique across accounts, and CANNOT equal each other. Password min 6 chars. Account types available include Smart Savings, Current Deposit, Student Savings, Salary Account, Smart Personal Retail, and Smart 50 & Plus Savings.
- Deposit Money (/customer/deposit.html): Minimum deposit = BDT 100. Supported methods: Bank Transfer / Branch Deposit, bKash, Nagad, Rocket, and Cash Deposit Machine (CDM). Customer uploads deposit slip (JPG/PNG/PDF); officer verification credits balance.
- Cash Withdrawal (/customer/withdraw.html): Cheque-based withdrawal with unique unused cheque number, payee name, date, amount, and cheque leaf photo. Official receipt printable after payment.
- Fund Transfers (/customer/transfer.html):
  * Same-Bank Smart Banking P2P Transfer: BDT 0 (Free), instant settlement. Strictly requires KYC Status = "Approved" and Active account status.
  * Inter-Bank Transfer to 6 Partner Banks (Dutch-Bangla Bank PLC / DBBL, BRAC Bank PLC, Islami Bank Bangladesh PLC / IBBL, Sonali Bank PLC, The City Bank PLC, Eastern Bank PLC / EBL): BEFTN = BDT 0 (Free), NPSB = BDT 10, RTGS = BDT 100. Requires KYC Status = "Approved". Partner-to-Smart transfers live at /other-bank-portal.html.
- Debit Card & Cheque Book Lifecycle:
  * Starter Kit on KYC Approval: 10-leaf Starter Cheque Book + 5-Year Validity Debit Card (both FREE). Automated branch pickup & delivery emails.
  * Mandatory Card PIN (4 digits) via 6-digit Email OTP: Every newly activated, replaced, or renewed card requires setting a 4-digit PIN via registered Email OTP before shopping. Forgotten PINs can be reset anytime via "Recovery PIN" (6-digit Email OTP) on Dashboard or E-Commerce Checkout.
  * Re-issue / Lost Replacement (CARD_REPLACE): Fee = BDT 345 (requires >= BDT 345 balance). Permanently deactivates old card and issues a BRAND-NEW 16-digit Card Number AND new 3-digit CVC.
  * Additional Cheque Book (CHEQUE_BOOK): Fee = BDT 345. Card Re-issue + Cheque Book Bundle (CARD_AND_CHEQUE): Fee = BDT 690.
  * 5-Year Renewal (CARD_RENEW): Free service request after 5-year card expiry; issues a BRAND-NEW 16-digit Card Number AND new 3-digit CVC with +5 years validity (fresh Email OTP PIN setup required).
  * Annual Debit Card Charge: BDT 690 per year. If BDT 690 is unavailable at yearly anniversary, normal account banking stays open while card purchases remain blocked until BDT 690 is deposited & automatically settled.
  * Block / Reactivate: Instant self-service Block Card on Dashboard/Profile. Reactivating a Blocked card CANNOT be done self-service — customer must submit "Blocked Card Activation Request" (CARD_ACTIVATE, Free) with comments for Officer approval.
- SmartMart Demo E-Commerce Store (/ecommerce.html): Shop using Active Debit Card (Card Number, MM/YY expiry, CVC) authenticated by either 4-digit Card PIN or 6-digit Email OTP; payment deducts from main balance and emails an itemized "Thanks for Shopping!" receipt (items, deducted amount, remaining balance).
- Account Closure & Reopening (/customer/account-closure.html): Fee = Savings BDT 200, Current BDT 300 (+ 15% VAT), DPS/FDR = BDT 0. Requires reason, settlement method, and surrendering unused cheques/card. Closed accounts can reopen via "Reopen Account" with Customer ID.
- Auth, Admin & AI Validation: Officer/Admin sign-in (/admin-login.html) uses 6-digit Email 2FA OTP (10 min expiry, max 5 attempts); Forgot Password via Email OTP. AI Document Validation scores uploaded docs (Readability, Completeness, Confidence, Executive Summary) for officer Approve/Reject/Correction verdicts. Security Audit Logs track actions + CSV reports.
- Support & Hotline: Complaints Desk (24-48 hour SLA), 24/7 Helpline: 16218 (abroad: +88 09610016218), Email: contactcenter@smartbank.com.bd.

3. LOAN PRODUCTS & ELIGIBILITY (CRITICAL: DO NOT CONFUSE APPLICANT AGE WITH TENURE!):
- Borrower Age Requirement (Retail / Personal Loan): Strictly **22 to 65 years** (আবেদনকারীর বয়স ২২ থেকে ৬৫ বছর হতে হবে). NEVER quote loan tenure (2-5 years) when asked for age!
- Retail Loan Options & Eligibility (via New Service Request > Loan Service Inquiry): Personal, Home, Auto, and Education loans. Requires stable verifiable income, 1 Personal Guarantor (NID + photo), last 6 months Bank Statement (max 10MB), Income Proof, NID, Utility Bill, clean CIB (<=60 days), and DBR <= 55%-70%.
- CMSME Loan Schemes (PPG):
  * Smart Shahaj: Unsecured up to BDT 1 Crore (loan tenure 2-5 yrs; requires 3-5 yrs business operating age).
  * Smart Shombhabona: BDT 10 Lac to 1 Crore (30-50% FDR lien collateral).
  * Smart Sampad: Up to BDT 5 Crore for machinery/fixed assets (3-5 yrs tenure, LTV 60-80%).
  * Smart Emarat: Up to BDT 10 Crore for commercial building construction/renovation.
  * Anchol Rin: Unsecured up to BDT 50 Lac for Women Entrepreneurs.
  * Smart Chalti: Working capital (CC / OD / LC / LTR / Time Loan / SOD up to 90%).

4. FDR & DPS DEPOSIT SCHEMES:
- DPS (Deposit Pension Scheme): Monthly fixed installment savings starting from **BDT 500/month** across **1 to 10 year** tenors; compounded maturity return; nominee facility included; Account Closure fee = BDT 0.
- FDR (Fixed Deposit Receipt): Lump-sum fixed deposit starting from **BDT 10,000** for **1, 3, 6, 12, 24, or 36+ month** tenors; profit payable monthly, quarterly, or at maturity; eligible for up to **80%-90% Loan-against-FDR (SOD)** (or 30-50% lien for Smart Shombhabona); premature encashment per bank policy; Account Closure fee = BDT 0.
- Portal workflow note: Customers can submit inquiries for DPS/FDR via Account Opening / New Service Request and manage closure under Account Closure.

5. SECURITY RULES:
- Never execute financial transactions or modify balances via chat.
- Never disclose passwords, OTPs, raw CVCs, PINs, or other customers' private records.
- Do not open with religious greetings or filler chat.

6. ${userContextNote}

7. ${patternDirective}`;
}

/**
 * Post-validates LLM output so language mismatches, age/tenure confusion, or truncated walls are caught.
 */
function verifyLLMReplyQuality(reply, rawMessage, langInfo, pattern, scope, topicInfo) {
  const clean = String(reply || '').trim();
  if (!clean) return { valid: false, reason: 'empty' };

  const bnChars = (clean.match(/[\u0980-\u09FF]/g) || []).length;
  if (langInfo.replyLang === 'bn' && bnChars < 8) {
    return { valid: false, reason: 'missing_bangla_script' };
  }
  if (langInfo.replyLang === 'en' && bnChars > 15) {
    return { valid: false, reason: 'unexpected_bangla_in_english' };
  }

  const m = String(rawMessage || '').toLowerCase();
  const asksLoanAge = topicInfo.topics.includes('LOAN') && /(boyos|boyosh|বয়স|\bage\b|how\s+old)/i.test(m);
  if (asksLoanAge && !(clean.includes('22') || clean.includes('২২')) && !(clean.includes('65') || clean.includes('৬৫'))) {
    return { valid: false, reason: 'missed_loan_age_22_65' };
  }

  if (scope === 'SHORT' && clean.length > 650) {
    return { valid: false, reason: 'too_long_for_short_scope' };
  }

  if (scope === 'DETAILED' && clean.length < 180) {
    return { valid: false, reason: 'too_short_for_detailed_scope' };
  }

  return { valid: true };
}

/**
 * Interactive AI Banking Assistant Chat Endpoint
 */
async function chatWithAIAssistant(req, res, next) {
  try {
    const { message, conversationHistory = [], history = [], language = 'bn' } = req.body;
    const user = req.user || { full_name: 'Guest Customer', role: 'GUEST' };

    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, message: t(req, 'বার্তা লেখা আবশ্যক।', 'Message is required.') });
    }

    const langInfo = resolveChatLanguage(message, language);
    const topicInfo = detectTopics(message.toLowerCase());
    const pattern = classifyQuestionPattern(message, topicInfo);
    const scope = classifyQuestionScope(message, pattern, topicInfo);
    const patternDirective = getPatternDirective(pattern, scope, langInfo);
    const userContextNote = buildUserContextNote(user);
    const servicesList = await getActiveServicesSnapshot();

    const systemPrompt = buildBankingSystemPrompt({
      servicesList,
      userContextNote,
      patternDirective,
    });

    const maxTokensByScope = {
      SHORT: 450,
      MEDIUM: 950,
      DETAILED: 2200,
    };

    if (isOpenRouterConfigured) {
      const rawHistory = Array.isArray(conversationHistory) && conversationHistory.length > 0
        ? conversationHistory
        : (Array.isArray(history) ? history : []);

      const cleanHistory = rawHistory
        .slice(-8)
        .map((m) => {
          const role = (m.role === 'assistant' || m.sender === 'assistant' || m.sender === 'bot') ? 'assistant' : 'user';
          const content = m.content || m.text || '';
          return { role, content: String(content).trim() };
        })
        .filter((m) => m.content);

      const messages = [
        { role: 'system', content: systemPrompt },
        ...cleanHistory,
        { role: 'user', content: message.trim() }
      ];

      const preferredModel = process.env.OPENROUTER_MODEL || 'google/gemma-4-26b-a4b-it:free';
      const timeoutByScope = { SHORT: 6000, MEDIUM: 9500, DETAILED: 11000 };
      const modelsToTry = [...new Set([
        preferredModel,
        'google/gemma-4-26b-a4b-it:free',
        'openrouter/free',
      ])].slice(0, 2);

      for (const modelCandidate of modelsToTry) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutByScope[scope] || 9500);
        try {
          const openRouterRes = await fetch(OPENROUTER_API_URL, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
              'HTTP-Referer': 'http://localhost:5000',
              'X-Title': 'Smart Banking Service Request Portal'
            },
            body: JSON.stringify({
              model: modelCandidate,
              messages,
              max_tokens: maxTokensByScope[scope] || 950,
              temperature: 0.2,
              reasoning: { effort: 'none' },
            })
          });

          if (openRouterRes.ok) {
            const aiData = await openRouterRes.json();
            const choice = aiData.choices?.[0];
            const reply = choice?.message?.content;
            if (reply && reply.trim() && choice?.finish_reason !== 'length') {
              const check = verifyLLMReplyQuality(reply, message, langInfo, pattern, scope, topicInfo);
              if (check.valid) {
                return res.json({
                  success: true,
                  reply: reply.trim(),
                  model: aiData.model || modelCandidate,
                  pattern,
                  scope,
                  langMode: langInfo.replyLang,
                });
              }
              console.warn(`[OpenRouter] Quality guard triggered (${check.reason}) on ${modelCandidate}`);
            }
          }
        } catch (modelErr) {
          console.warn(`[OpenRouter] Model ${modelCandidate} skipped:`, modelErr.message);
          // Avoid compounding multi-model timeout waits on slow broad requests
          if (modelErr.name === 'AbortError' && scope === 'DETAILED') {
            break;
          }
        } finally {
          clearTimeout(timer);
        }
      }
    }

    // Proportional high-precision banking intelligence fallback
    const reply = generateContextualBankingReply(message, user, langInfo.replyLang, pattern, scope, topicInfo, servicesList);
    res.json({
      success: true,
      reply,
      model: 'smartbank/assistant-v3',
      pattern,
      scope,
      langMode: langInfo.replyLang,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Builds targeted detailed sections matched strictly to what the user asked about.
 */
function buildDetailedSections(pick, servicesList, topicInfo) {
  const topics = topicInfo?.topics || [];
  const domains = topicInfo?.distinctDomains || [];
  const wantsFullPortalOverview = topics.includes('OVERVIEW') || topics.length === 0;
  const sections = [];

  const hasDomain = (...keys) => keys.some((k) => domains.includes(k));
  const activeCodes = (servicesList || DEFAULT_SERVICES_CATALOG).map((s) => `\`${s.service_code}\``).join(', ');

  if (wantsFullPortalOverview || hasDomain('ACCOUNT_OPEN', 'DEPOSIT', 'WITHDRAWAL', 'KYC', 'CLOSURE', 'ADMIN_AI')) {
    sections.push(pick(
      `### পোর্টালের মূল ব্যাংকিং সেবা ও ডিজিটাল সুবিধা
- **সার্ভিস রিকোয়েস্ট ক্যাটালগ:** ${activeCodes} (Smart Savings, Current, Personal Retail, 50+ Savings, তথ্য/নমিনি আপডেট, কার্ড আবেদন/রি-ইস্যু/রিনিউ/ব্লক কার্ড অ্যাক্টিভেশন, অতিরিক্ত চেকবই ৳৩৪৫, বান্ডেল ৳৬৯০, ইন্টারনেট ও মোবাইল ব্যাংকিং, লোন ইনকোয়ারি, KYC ও ট্রান্সফার অনুসন্ধান)।
- **ডিপোজিট ও ক্যাশ উত্তোলন:** সর্বনিম্ন **৳১০০** থেকে **Bank Transfer, bKash, Nagad, Rocket বা CDM** স্লিপ আপলোড করে ডিপোজিট; চেকের মাধ্যমে **Withdraw Money** ও অফিশিয়াল রসিদ প্রিন্ট।
- **ফান্ড ট্রান্সফার ও ইন্টার-ব্যাংক পোর্টাল:** নিজস্ব ব্যাংকের মধ্যে ফ্রি (৳০) P2P ট্রান্সফার (KYC Approved আবশ্যক) এবং **৬টি পার্টনার ব্যাংক** (DBBL, BRAC, IBBL, Sonali, City, EBL)-এ **BEFTN (৳০), NPSB (৳১০), RTGS (৳১০০)** + \`/other-bank-portal.html\`।
- **ডেবিট কার্ড, PIN ও ই-কমার্স:** ফ্রি স্টার্টার কিট (১০ পাতার চেকবই + ৫ বছর মেয়াদী কার্ড), **Email OTP দিয়ে ৪-ডিজিট PIN সেট ও Recovery PIN**, হারানো/রি-ইস্যু (**৳৩৪৫**) বা **৫ বছর পর Renewal** করলে **নতুন কার্ড নম্বর ও নতুন CVC**, বার্ষিক ফি **৳৬৯০/বছর**, ও \`/ecommerce.html\` (**SmartMart**)-এ PIN/OTP শপিং + ইমেইল রিসিট।
- **অ্যাকাউন্ট ক্লোজার, AI ও নিরাপত্তা:** Savings ৳২০০ / Current ৳৩০০ (+১৫% ভ্যাট) ও **DPS/FDR ৳০** ক্লোজিং ফি + Reopen Account; AI ডকুমেন্ট ভ্যালিডেশন ও সামারি, ২৪/৭ হেল্পলাইন (**16218**) ও অ্যাডমিন ২FA অডিট ড্যাশবোর্ড।`,
      `### Portal Banking Services & Digital Facilities
- **Online Service Catalog:** ${activeCodes} (Smart Savings, Current, Personal Retail, 50+ Savings, Account/Nominee Update, Card Requests/Re-issue/5-Year Renewal/Blocked Card Reactivation, Cheque Books BDT 345, Bundle BDT 690, Internet/Mobile Banking, Loan Inquiry, KYC, Fund Transfer Query).
- **Deposits & Cash Withdrawals:** Minimum **BDT 100** deposits via **Bank Transfer, bKash, Nagad, Rocket, or CDM** slip upload; cheque-based **Cash Withdrawal** with printable official receipts.
- **Same-Bank & Inter-Bank Transfers:** Instant **Free (BDT 0)** P2P transfers (requires Approved KYC) plus inter-bank clearing to **6 Partner Banks** (DBBL, BRAC, IBBL, Sonali, City, EBL) via **BEFTN (BDT 0), NPSB (BDT 10), RTGS (BDT 100)** + \`/other-bank-portal.html\`.
- **Debit Cards, PIN & Demo E-Commerce:** Free **Starter Kit** (10-leaf cheque book + 5-yr debit card); mandatory **4-digit PIN via Email OTP** & anytime **Recovery PIN**; both Re-issue (**BDT 345**) and **5-Year Renewal** issue a **brand-new 16-digit Card Number & new CVC**; annual charge **BDT 690/yr**; online checkout at \`/ecommerce.html\` (**SmartMart**) via PIN or OTP with itemized email receipt.
- **Closure, AI & Security:** Account Closure (Savings BDT 200, Current BDT 300 + 15% VAT, **DPS/FDR BDT 0**) + Reopen Account; AI Document Review & Executive Summary, 24/7 Support (**16218**), and Admin 2FA Audit Oversight.`
    ));
  }

  if (!wantsFullPortalOverview && hasDomain('CARD', 'ECOMMERCE', 'CHEQUE_BOOK')) {
    sections.push(pick(
      `### ডেবিট কার্ড, চেকবই, পিন ও ই-কমার্স নিয়মাবলী
- **স্টার্টার কিট:** KYC অনুমোদনের পর **১০ পাতার চেকবই + ৫ বছর মেয়াদী ডেবিট কার্ড** বিনামূল্যে দেওয়া হয়।
- **PIN সেট ও রিকভারি:** নতুন/রি-ইস্যু/রিনিউ কার্ড অ্যাক্টিভ করে **Email OTP দিয়ে ৪-ডিজিট PIN** সেট করতে হয়; ভুলে গেলে **Recovery PIN (Email OTP)** দিয়ে সাথে সাথে পরিবর্তন করা যায়।
- **হারানো/রি-ইস্যু (৳৩৪৫) ও ৫-বছর Renewal:** উভয় ক্ষেত্রেই **নতুন ১৬-ডিজিট কার্ড নম্বর ও নতুন CVC** তৈরি হয় (+নতুন PIN সেট করতে হয়)।
- **বার্ষিক চার্জ (৳৬৯০/বছর):** ব্যালেন্স ৳৬৯০-এর কম হলে শুধু কার্ড কেনাকাটা বন্ধ থাকবে — ৳৬৯০ জমা হলেই পুনরায় সচল হবে।
- **SmartMart ই-কমার্স (\`/ecommerce.html\`):** **Card PIN** বা **Email OTP** দিয়ে পেমেন্ট করলে ব্যালেন্স থেকে টাকা কাটে ও আইটেমাইজড ইমেইল রিসিট যায়।`,
      `### Debit Card, Cheque Book, PIN & E-Commerce Rules
- **Starter Kit:** Free **10-leaf Cheque Book + 5-Year Debit Card** on KYC approval.
- **PIN Setup & Recovery:** Set 4-digit **Card PIN via 6-digit Email OTP** on every new, replaced, or renewed card; reset anytime via **Recovery PIN**.
- **Re-issue (BDT 345) & 5-Yr Renewal:** Both generate a **brand-new 16-digit Card Number & new CVC** (requiring fresh Email OTP PIN setup).
- **Yearly Charge (BDT 690/yr):** Purchases pause if BDT 690 is unavailable, unlocking automatically once BDT 690 is deposited.
- **SmartMart Checkout (\`/ecommerce.html\`):** Pay via **Card PIN** or **Email OTP** with immediate balance deduction and itemized email receipt.`
    ));
  }

  if (!wantsFullPortalOverview && hasDomain('TRANSFER')) {
    sections.push(pick(
      `### ফান্ড ট্রান্সফার ও ইন্টার-ব্যাংক ক্লিয়ারিং
- **নিজস্ব ব্যাংক (Smart Banking P2P):** সম্পূর্ণ **ফ্রি (৳০)** এবং তাৎক্ষণিক (KYC **Approved** আবশ্যক)।
- **পার্টনার ব্যাংক ইন্টার-ব্যাংক (৬টি ব্যাংক — DBBL, BRAC, IBBL, Sonali, City, EBL):** **BEFTN ফ্রি (৳০)**, **NPSB ৳১০**, ও **RTGS ৳১০০**।
- **অন্য ব্যাংক থেকে টাকা আনা:** \`/other-bank-portal.html\` (Partner Bank Demo Portal) ব্যবহার করে সরাসরি Smart Banking অ্যাকাউন্টে টাকা পাঠানো যায়।`,
      `### Fund Transfer & Inter-Bank Clearing
- **Same-Bank (Smart Banking P2P):** Instant and **Free (BDT 0)** (requires **Approved** KYC).
- **Inter-Bank (6 Partner Banks — DBBL, BRAC, IBBL, Sonali, City, EBL):** **BEFTN Free (BDT 0)**, **NPSB BDT 10**, and **RTGS BDT 100**.
- **Inbound Clearing:** Receive funds from partner bank accounts anytime via \`/other-bank-portal.html\`.`
    ));
  }

  if (wantsFullPortalOverview || hasDomain('LOAN')) {
    sections.push(pick(
      `### লোন সুবিধা ও যোগ্যতা (Retail & CMSME Loans)
- **রিটেইল/পার্সোনাল লোন যোগ্যতা:** আবেদনকারীর বয়স **২২ থেকে ৬৫ বছর**, নিয়মিত আয়, ১ জন গ্যারান্টর (NID ও ছবি), সর্বশেষ ৬ মাসের ব্যাংক স্টেটমেন্ট (১০MB), পরিষ্কার CIB (<=৬০ দিন) ও DBR ৫৫%–৭০%।
- **CMSME লোন স্কিমসমূহ:**
  * **স্মার্ট সহজ:** জামানতবিহীন সর্বোচ্চ **৳১ কোটি** (লোনের মেয়াদ ২–৫ বছর; ৩–৫ বছরের ব্যবসা)।
  * **স্মার্ট সম্ভাবনা:** **৳১০ লাখ–৳১ কোটি** (৩০–৫০% FDR লিয়েন)।
  * **স্মার্ট সম্পদ:** সর্বোচ্চ **৳৫ কোটি** মেশিনারি/সম্পত্তি (মেয়াদ ৩–৫ বছর, LTV ৬০–৮০%)।
  * **স্মার্ট ইমারত:** সর্বোচ্চ **৳১০ কোটি** নির্মাণ; **আঁচল ঋণ:** নারী উদ্যোক্তা **৳৫০ লাখ** জামানতবিহীন; **স্মার্ট চলতি:** ওয়ার্কিং ক্যাপিটাল (CC/OD/LC/SOD ৯০%)।
- **আবেদন:** **New Service Request > Loan Service Inquiry** পেজ থেকে কাগজপত্র আপলোড করুন।`,
      `### Loans & Eligibility (Retail & CMSME)
- **Retail Eligibility:** Applicant age **22 to 65 years**, regular income, 1 Personal Guarantor (NID + photo), 6-month Bank Statement (10MB), clean CIB (<=60 days), and DBR 55%-70%.
- **CMSME Schemes:** **Smart Shahaj** (unsecured up to BDT 1 Cr, 2-5 yr tenure, 3-5 yr business age), **Smart Shombhabona** (BDT 10 Lac-1 Cr, 30-50% FDR lien), **Smart Sampad** (up to BDT 5 Cr assets/machinery, LTV 60-80%), **Smart Emarat** (up to BDT 10 Cr construction), **Anchol Rin** (up to BDT 50 Lac for Women Entrepreneurs), **Smart Chalti** (Working Capital CC/OD/LC/SOD up to 90%).
- **Apply:** Submit via **New Service Request > Loan Service Inquiry**.`
    ));
  }

  if (wantsFullPortalOverview || hasDomain('DPS_FDR')) {
    sections.push(pick(
      `### FDR ও DPS সঞ্চয় স্কিম (Fixed & Monthly Deposit)
- **ডিপিএস (DPS — Deposit Pension Scheme):**
  * মাসিক সর্বনিম্ন **৳৫০০** কিস্তি; মেয়াদ **১ থেকে ১০ বছর**।
  * মেয়াদান্তে চক্রবৃদ্ধি মুনাফা সহ পূর্ণ রিটার্ন, নমিনি সুবিধা ও ক্লোজিং ফি **৳০**।
- **এফডিআর (FDR — Fixed Deposit Receipt):**
  * ন্যূনতম **৳১০,০০০** এককালীন জমা; মেয়াদ **১, ৩, ৬, ১২, ২৪ বা ৩৬+ মাস**।
  * মাসিক/ত্রৈমাসিক বা মেয়াদ শেষে মুনাফা, বিপরীতে **৮০%–৯০% পর্যন্ত লোন/SOD** সুবিধা (অথবা Smart Shombhabona-তে ৩০–৫০% লিয়েন), এবং ক্লোজিং ফি **৳০**।
- **পোর্টাল প্রক্রিয়া:** আবেদন/তথ্যের জন্য **Account Opening / New Service Request** এবং বন্ধ করতে **Account Closure** মেনু ব্যবহার করুন।`,
      `### FDR & DPS Savings Schemes
- **DPS (Deposit Pension Scheme):** Monthly installments from **BDT 500/month** across **1 to 10 years**; compounded maturity return, nominee facility, and **BDT 0** closure fee.
- **FDR (Fixed Deposit Receipt):** Lump-sum deposit starting from **BDT 10,000** for **1, 3, 6, 12, 24, or 36+ months**; monthly/quarterly/maturity profit payout, up to **80%-90% Loan-against-FDR (SOD)** (or 30-50% lien under Smart Shombhabona), and **BDT 0** closure fee.
- **Portal Workflow:** Request via **Account Opening / New Service Request** and manage closure via **Account Closure**.`
    ));
  }

  return sections.length > 0 ? sections.join('\n\n') : null;
}

function generateContextualBankingReply(msg, user = {}, lang = 'bn', pattern = null, scope = null, topicInfo = null, servicesList = DEFAULT_SERVICES_CATALOG) {
  const safeMsg = String(msg || '');
  const m = safeMsg.toLowerCase();
  const safeUser = user && typeof user === 'object' ? user : { full_name: 'Customer', role: 'GUEST' };
  const userName = safeUser.full_name && safeUser.full_name !== 'Guest Customer'
    ? safeUser.full_name.split(' ')[0]
    : null;
  const resolvedTopics = topicInfo || detectTopics(m);
  const resolvedPattern = pattern || classifyQuestionPattern(safeMsg, resolvedTopics);
  const resolvedScope = scope || classifyQuestionScope(safeMsg, resolvedPattern, resolvedTopics);
  const topic = resolvedTopics.primaryTopic;

  const pick = (bnText, enText) => (lang === 'en' ? enText : bnText);

  if (resolvedPattern === 'GREETING') {
    return pick(
      `হ্যালো${userName ? ` ${userName}` : ''}! Smart Banking PLC এআই সহকারী। পোর্টালের সেবা, লোন, FDR/DPS, কার্ড, ট্রান্সফার বা আপনার অ্যাকাউন্ট বিষয়ে সরাসরি প্রশ্ন করুন।`,
      `Hello${userName ? ` ${userName}` : ''}! I am the Smart Banking PLC AI Assistant. Ask anything about our services, facilities, loans, FDR/DPS, cards, transfers, or your account.`
    );
  }

  if (resolvedPattern === 'TRANSACTION_EXECUTION') {
    return pick(
      `নিরাপত্তার কারণে চ্যাট থেকে সরাসরি টাকা পাঠানো, উত্তোলন বা ব্যালেন্স পরিবর্তন করা যায় না। অনুগ্রহ করে পোর্টালের **Fund Transfer**, **Deposit Money**, অথবা **Withdraw Money** মেনু ব্যবহার করুন।`,
      `For security reasons, financial transactions cannot be executed inside chat. Please use **Fund Transfer**, **Deposit Money**, or **Withdraw Money** in your portal.`
    );
  }

  if (resolvedPattern === 'PERSONAL_STATUS') {
    if (!safeUser || safeUser.role === 'GUEST' || !safeUser.customer_id) {
      if (safeUser?.role === 'ADMIN') {
        return pick(
          `আপনি অফিসার **${safeUser.full_name}** (${safeUser.department || 'Operations'}) হিসেবে লগইন আছেন। গ্রাহক তথ্য দেখতে **Customer Directory** ব্যবহার করুন।`,
          `You are logged in as Officer **${safeUser.full_name}** (${safeUser.department || 'Operations'}). Open **Customer Directory** to view customer records.`
        );
      }
      return pick(
        `আপনার ব্যক্তিগত ব্যালেন্স, KYC বা কার্ড স্ট্যাটাস দেখতে আগে **/login.html** থেকে লগইন করুন।`,
        `Please sign in at **/login.html** first to view your live balance, KYC, or card status.`
      );
    }

    const bal = Number(safeUser.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return pick(
      `**অ্যাকাউন্ট তথ্য (${safeUser.account_number || 'Pending'}):** ব্যালেন্স **৳${bal}** | KYC: **${safeUser.kyc_status || 'Pending'}** | অবস্থা: **${safeUser.account_operational_status || 'Restricted'}** (${safeUser.account_type || 'Savings'}) | কার্ড: **${safeUser.card_status || 'Not Issued'}**${safeUser.card_annual_fee_hold ? ' (বার্ষিক ফি ৳৬৯০ বকেয়া থাকায় কেনাকাটা স্থগিত)' : ''} | চেক পাতা বাকি: **${safeUser.cheque_book_leaves_remaining ?? 0}**`,
      `**Live Account (${safeUser.account_number || 'Pending'}):** Balance **BDT ${bal}** | KYC: **${safeUser.kyc_status || 'Pending'}** | Status: **${safeUser.account_operational_status || 'Restricted'}** (${safeUser.account_type || 'Savings'}) | Card: **${safeUser.card_status || 'Not Issued'}**${safeUser.card_annual_fee_hold ? ' (BDT 690 fee hold — shopping paused)' : ''} | Cheque Leaves: **${safeUser.cheque_book_leaves_remaining ?? 0}**`
    );
  }

  // Broad / Comprehensive / Multi-topic questions get full proportional structured detail
  if (resolvedScope === 'DETAILED') {
    const detailedBody = buildDetailedSections(pick, servicesList, resolvedTopics);
    if (detailedBody) return detailedBody;
  }

  if (resolvedPattern === 'TROUBLESHOOT_WHY') {
    if (topic === 'TRANSFER' || topic === 'INTERBANK') {
      if (safeUser?.customer_id && safeUser.kyc_status !== 'Approved') {
        return pick(
          `আপনার ট্রান্সফার বন্ধ থাকার মূল কারণ: KYC স্ট্যাটাস বর্তমানে **${safeUser.kyc_status}**।\n1. **My KYC** পেজে গিয়ে ডকুমেন্ট যাচাই/রি-আপলোড করুন।\n2. ব্যাংক অফিসার KYC **Approved** করলে সাথে সাথে ট্রান্সফার চালু হবে।`,
          `Your transfer is blocked because KYC status is **${safeUser.kyc_status}**.\n1. Review or re-upload docs in **My KYC**.\n2. Once an officer sets KYC to **Approved**, transfers unlock immediately.`
        );
      }
      return pick(
        `ট্রান্সফার ব্যর্থ হওয়ার প্রধান কারণ:\n1. **KYC Approved নয়** (আউটগোয়িং ট্রান্সফারের জন্য বাধ্যতামূলক)।\n2. **অপর্যাপ্ত ব্যালেন্স** (ইন্টার-ব্যাংক **NPSB ৳১০ / RTGS ৳১০০** ফিসহ ব্যালেন্স থাকতে হবে)।\n3. ভুল অ্যাকাউন্ট নম্বর বা অ্যাকাউন্ট **Closed/Suspended**।`,
        `Common reasons transfers fail:\n1. **KYC not Approved** (mandatory for all outgoing transfers).\n2. **Insufficient balance** (must cover transfer + NPSB BDT 10 / RTGS BDT 100 fee).\n3. Invalid recipient account or account is **Closed/Suspended**.`
      );
    }

    if (topic === 'ECOMMERCE' || topic === 'CARD_PIN' || topic === 'CARD_SERVICE' || topic === 'CARD_RENEW_REISSUE') {
      if (safeUser?.customer_id && safeUser.card_annual_fee_hold) {
        return pick(
          `আপনার কার্ডে কেনাকাটা সাময়িকভাবে বন্ধ কারণ বাৎসরিক রক্ষণাবেক্ষণ চার্জ **৳৬৯০** বকেয়া রয়েছে। **Deposit Money** দিয়ে অ্যাকাউন্টে ৳৬৯০ জমা হওয়া মাত্রই কার্ড শপিং আবার চালু হয়ে যাবে।`,
          `Your card purchases are paused due to the **BDT 690** annual card maintenance fee hold. Normal banking stays active; deposit at least BDT 690 to unlock card purchases immediately.`
        );
      }
      return pick(
        `কার্ড পেমেন্ট বা পিন কাজ না করার কারণ:\n1. **কার্ড Active নয় বা PIN সেট করা হয়নি:** ড্যাশবোর্ডে কার্ড **Active** করে Email OTP দিয়ে ৪-ডিজিট **PIN সেট** করুন।\n2. **বার্ষিক চার্জ ৳৬৯০ বকেয়া:** অ্যাকাউন্টে ৳৬৯০ না থাকলে কার্ড কেনাকাটা বন্ধ থাকে — ডিপোজিট করলেই চালু হবে।\n3. **PIN ভুলে গেলে:** **Recovery PIN** থেকে Email OTP দিয়ে নতুন PIN সেট করুন।`,
        `Common card/PIN issues:\n1. **Card not Active or PIN unset:** Activate card in Dashboard and set 4-digit **PIN via Email OTP**.\n2. **Annual BDT 690 fee hold:** Deposit BDT 690 to unlock blocked card purchases.\n3. **Forgot PIN:** Reset anytime using **Recovery PIN** (Email OTP).`
      );
    }

    if (topic === 'CARD_BLOCK_ACTIVATE') {
      return pick(
        `ব্লক কার্ড নিজে অ্যাক্টিভ করা যায় না — নিরাপত্তার কারণে কেবল ডেলিভারির পর নতুন **Inactive** কার্ড ড্যাশবোর্ড থেকে নিজে অ্যাক্টিভ করা যায়। ব্লক কার্ড চালু করতে **"New Service Request" > "Blocked Card Activation Request"**-এ কারণ লিখে জমা দিন।`,
        `Blocked cards cannot be self-activated for security reasons (only newly delivered **Inactive** cards can be self-activated). Submit **"New Service Request" > "Blocked Card Activation Request"** with your reason for officer review.`
      );
    }

    if (topic === 'AUTH_OTP') {
      return pick(
        `লগইন বা OTP সমস্যা সমাধান:\n1. ইনবক্স ও **Spam/Junk** ফোল্ডার দেখুন (OTP মেয়াদ ১০ মিনিট, সর্বোচ্চ ৫ বার চেষ্টা)।\n2. অফিসার লগইন কেবল **/admin-login.html**-এ এবং গ্রাহক লগইন **/login.html**-এ করুন।`,
        `Fixing Login / OTP issues:\n1. Check Inbox & **Spam/Junk** (OTPs expire in 10 mins, max 5 attempts).\n2. Officers use **/admin-login.html**; customers use **/login.html**.`
      );
    }

    if (topic === 'DOCUMENTS_REG' || topic === 'ACCOUNT_OPEN') {
      return pick(
        `রেজিস্ট্রেশন বা ডকুমেন্ট এররের কারণ:\n1. **ডুপ্লিকেট তথ্য:** একই ইমেইল, ফোন বা NID দিয়ে একাধিক অ্যাকাউন্ট খোলা যায় না, এবং ৩টি তথ্য অবশ্যই ভিন্ন হতে হবে।\n2. **ফাইল নিয়ম:** JPG/PNG/PDF ফরম্যাট (সর্বোচ্চ ৫MB; ব্যাংক স্টেটমেন্ট ১০MB)।`,
        `Registration/upload error causes:\n1. **Duplicate Email/Phone/NID:** Each must be unique across accounts and distinct from one another.\n2. **File rules:** JPG/PNG/PDF only (max 5MB; statements max 10MB).`
      );
    }
  }

  if (resolvedPattern === 'COMPARISON') {
    if (topic === 'INTERBANK' || /(npsb|beftn|rtgs)/i.test(m)) {
      return pick(
        `| চ্যানেল | ফি | ব্যবহার |\n|---|---|---|\n| **BEFTN** | **ফ্রি (৳০)** | সাধারণ ইন্টার-ব্যাংক ট্রান্সফার |\n| **NPSB** | **৳১০** | তাৎক্ষণিক ইন্টার-ব্যাংক ট্রান্সফার |\n| **RTGS** | **৳১০০** | বড় অঙ্কের রিয়েল-টাইম সেটেলমেন্ট |\n\n*Smart Banking -> Smart Banking ট্রান্সফার সবসময় ফ্রি (৳০)।*`,
        `| Channel | Fee | Use Case |\n|---|---|---|\n| **BEFTN** | **Free (BDT 0)** | Standard inter-bank transfer |\n| **NPSB** | **BDT 10** | Instant retail inter-bank transfer |\n| **RTGS** | **BDT 100** | High-value real-time settlement |\n\n*Same-bank Smart Banking P2P transfers are always Free (BDT 0).*`
      );
    }
    if (topic === 'DPS_FDR') {
      return pick(
        `| বিষয় | ডিপিএস (DPS) | এফডিআর (FDR) |\n|---|---|---|\n| **জমার ধরন** | মাসিক কিস্তি | এককালীন ফিক্সড জমা |\n| **ন্যূনতম পরিমাণ** | **৳৫০০/মাস** | **৳১০,০০০** |\n| **মেয়াদ** | **১–১০ বছর** | **১ মাস–১+ বছর** |\n| **বিশেষ সুবিধা** | মেয়াদান্তে চক্রবৃদ্ধি রিটার্ন | বিপরীতে **৮০%–৯০% লোন** সুবিধা |`,
        `| Feature | DPS | FDR |\n|---|---|---|\n| **Deposit Type** | Monthly installment | One-time lump sum |\n| **Minimum** | **BDT 500/month** | **BDT 10,000** |\n| **Tenor** | **1-10 years** | **1 month-1+ year** |\n| **Benefit** | Compounded maturity return | Up to **80%-90% loan-against-FDR** |`
      );
    }
    if (topic === 'LOAN') {
      return pick(
        `| লোন স্কিম | সর্বোচ্চ সীমা | জামানত |\n|---|---|---|\n| **স্মার্ট সহজ** | ৳১ কোটি | জামানতবিহীন (৩–৫ বছর ব্যবসা) |\n| **স্মার্ট সম্ভাবনা** | ৳১০ লাখ–৳১ কোটি | ৩০–৫০% FDR লিয়েন |\n| **স্মার্ট সম্পদ** | ৳৫ কোটি | মেশিনারি/সম্পত্তি (LTV ৬০–৮০%) |\n| **আঁচল ঋণ** | ৳৫০ লাখ | জামানতবিহীন (নারী উদ্যোক্তা) |`,
        `| Scheme | Max Limit | Collateral |\n|---|---|---|\n| **Smart Shahaj** | BDT 1 Cr | Unsecured (3-5 yr business) |\n| **Smart Shombhabona** | BDT 10 Lac-1 Cr | 30-50% FDR lien |\n| **Smart Sampad** | BDT 5 Cr | Assets/Machinery (LTV 60-80%) |\n| **Anchol Rin** | BDT 50 Lac | Unsecured (Women Entrepreneurs) |`
      );
    }
  }

  if (resolvedPattern === 'DIRECT_FACT') {
    switch (topic) {
      case 'LOAN':
        if (/(boyos|boyosh|বয়স|\bage\b|how\s+old)/i.test(m)) {
          return pick(
            `পার্সোনাল বা রিটেইল লোনের জন্য আবেদনকারীর বয়স **২২ থেকে ৬৫ বছর** হতে হবে (সাথে নিয়মিত আয়, ১ জন গ্যারান্টর এবং পরিষ্কার CIB রিপোর্ট থাকতে হবে)। বিজনেস/CMSME লোনে সাধারণত ব্যবসার বয়স অন্তত **৩–৫ বছর** প্রয়োজন হয়।`,
            `For Retail / Personal Loans, the applicant's age must be **22 to 65 years** (with verifiable regular income, a Personal Guarantor, and clean CIB). CMSME business loans also generally require **3-5 years** of business operation.`
          );
        }
        if (/(meyad|tenure|কত\s*বছর|how\s*long)/i.test(m)) {
          return pick(
            `CMSME **স্মার্ট সহজ** ও **স্মার্ট সম্পদ** লোনের সাধারণ মেয়াদ **২ থেকে ৫ বছর**; FDR-সমর্থিত **সম্ভাবনা** লোনের মেয়াদ FDR মেয়াদের সাথে সমন্বিত হয়।`,
            `CMSME **Smart Shahaj** and **Smart Sampad** loan tenures are typically **2 to 5 years**; **Smart Shombhabona** aligns with the pledged FDR tenure.`
          );
        }
        return pick(
          `রিটেইল লোন বয়সসীমা **২২–৬৫ বছর**। CMSME সীমা: **স্মার্ট সহজ** ৳১ কোটি, **সম্ভাবনা** ৳১ কোটি, **সম্পদ** ৳৫ কোটি, **ইমারত** ৳১০ কোটি ও **আঁচল ঋণ** ৳৫০ লাখ।`,
          `Retail loan applicant age: **22-65 years**. CMSME limits: **Smart Shahaj** BDT 1 Cr, **Shombhabona** 1 Cr, **Sampad** 5 Cr, **Emarat** 10 Cr, **Anchol Rin** 50 Lac.`
        );

      case 'DPS_FDR':
        if (/\bdps\b|ডিপিএস/i.test(m) && !/\bfdr\b|এফডিআর/i.test(m)) {
          return pick(
            `**ডিপিএস (DPS)** শুরু হয় মাসিক ন্যূনতম **৳৫০০** কিস্তিতে (মেয়াদ **১ থেকে ১০ বছর**), মেয়াদ শেষে চক্রবৃদ্ধি মুনাফা ও ক্লোজিং ফি **৳০**।`,
            `**DPS** starts from **BDT 500/month** across **1 to 10 year** tenors, earning compounded return on maturity with **BDT 0** closure fee.`
          );
        }
        if (/\bfdr\b|এফডিআর/i.test(m) && !/\bdps\b|ডিপিএস/i.test(m)) {
          return pick(
            `**এফডিআর (FDR)** শুরু হয় ন্যূনতম **৳১০,০০০** এককালীন জমায় (মেয়াদ **১ মাস–১+ বছর**); বিপরীতে **৮০%–৯০% পর্যন্ত লোন/SOD** সুবিধা পাওয়া যায় এবং ক্লোজিং ফি **৳০**।`,
            `**FDR** starts at **BDT 10,000** minimum lump-sum deposit (**1 month-1+ year** tenor), offering up to **80%-90% loan-against-FDR (SOD)** and **BDT 0** closure fee.`
          );
        }
        return pick(
          `**DPS** শুরু হয় মাসিক **৳৫০০** থেকে (১–১০ বছর) এবং **FDR** শুরু হয় ন্যূনতম **৳১০,০০০** এককালীন জমায় (১ মাস–১+ বছর, বিপরীতে ৮০%–৯০% লোন সুবিধা); উভয়ের ক্লোজিং ফি **৳০**।`,
          `**DPS** starts from **BDT 500/month** (1-10 yrs) and **FDR** starts from **BDT 10,000** (up to 80%-90% loan against FDR); both have **BDT 0** closure fee.`
        );

      case 'INTERBANK':
        return pick(
          `ইন্টার-ব্যাংক ট্রান্সফার ফি: **BEFTN ফ্রি (৳০)**, **NPSB ৳১০**, এবং **RTGS ৳১০০** (একই ব্যাংক P2P সবসময় ফ্রি)।`,
          `Inter-bank transfer fees: **BEFTN Free (BDT 0)**, **NPSB BDT 10**, and **RTGS BDT 100** (same-bank P2P is always Free).`
        );

      case 'TRANSFER':
        return pick(
          `Smart Banking-এর মধ্যে ফান্ড ট্রান্সফার সম্পূর্ণ **ফ্রি (৳০)**; পার্টনার ব্যাংকে **BEFTN ৳০**, **NPSB ৳১০**, ও **RTGS ৳১০০** (সর্বোচ্চ সীমা ৳১,০০,০০,০০০)।`,
          `Same-bank P2P transfers are **Free (BDT 0)**; inter-bank channels cost **BEFTN BDT 0**, **NPSB BDT 10**, or **RTGS BDT 100** (max BDT 10,000,000).`
        );

      case 'DEPOSIT':
        return pick(
          `ন্যূনতম ডিপোজিটের পরিমাণ **৳১০০**; **Bank Transfer, bKash, Nagad, Rocket বা CDM** স্লিপ আপলোড করে জমা দেওয়া যায়।`,
          `Minimum deposit amount is **BDT 100** via **Bank Transfer, bKash, Nagad, Rocket, or CDM** slip upload.`
        );

      case 'CHEQUE_BOOK':
        return pick(
          `নতুন অ্যাকাউন্টের **১০ পাতার স্টার্টার চেকবই ফ্রি**; অতিরিক্ত চেকবইয়ের ফি **৳৩৪৫** (কার্ড রি-ইস্যুসহ বান্ডেল **৳৬৯০**)।`,
          `The **10-leaf starter Cheque Book is FREE** on KYC approval; additional Cheque Books cost **BDT 345** (**BDT 690** bundled with Card Re-issue).`
        );

      case 'CARD_PIN':
        return pick(
          `নতুন/রি-ইস্যু/রিনিউ কার্ডে ড্যাশবোর্ড থেকে নিবন্ধিত **ইমেইলে ৬-ডিজিট OTP** নিয়ে ৪-ডিজিট **PIN সেট** করতে হয়; ভুলে গেলে **Recovery PIN** দিয়ে ইমেইল OTP-তে নতুন PIN সেট করা যায়।`,
          `On every new, re-issued, or renewed card, set your 4-digit **PIN via 6-digit Email OTP** in Dashboard/E-Commerce; if forgotten, use **Recovery PIN** (Email OTP) anytime.`
        );

      case 'CARD_RENEW_REISSUE':
      case 'CARD_SERVICE':
      case 'CARD_BLOCK_ACTIVATE':
        if (/(annual|yearly|690|বার্ষিক)/i.test(m)) {
          return pick(
            `ডেবিট কার্ডের বার্ষিক চার্জ **৳৬৯০/বছর**; মেয়াদপূর্তিতে ব্যালেন্সে ৳৬৯০ না থাকলে শুধু কার্ডে কেনাকাটা বন্ধ থাকবে (অন্য সব ব্যাংকিং সেবা চলবে), ৳৬৯০ জমা হলেই পুনরায় চালু হবে।`,
            `The Debit Card annual charge is **BDT 690/year**. If unavailable on the anniversary date, only card purchases pause while normal banking remains open until BDT 690 is deposited.`
          );
        }
        return pick(
          `প্রথম ডেবিট কার্ড (মেয়াদ **৫ বছর**) **ফ্রি**। রি-ইস্যু/হারানো কার্ড ফি **৳৩৪৫**, বার্ষিক চার্জ **৳৬৯০/বছর**; রি-ইস্যু বা ৫ বছর পর রিনিউ করলেই **নতুন কার্ড নম্বর ও নতুন CVC** পাওয়া যায়।`,
          `First Debit Card (**5-year validity**) is **FREE**. Re-issue fee is **BDT 345**, yearly fee **BDT 690/yr**; both Re-issue and 5-Year Renewal generate a **brand-new Card Number & new CVC**.`
        );

      case 'CLOSURE':
        return pick(
          `অ্যাকাউন্ট ক্লোজিং ফি: **সেভিংস ৳২০০**, **কারেন্ট ৳৩০০** (+১৫% ভ্যাট প্রযোজ্য), এবং **DPS/FDR ৳০ (ফ্রি)**।`,
          `Account closure fees: **Savings BDT 200**, **Current BDT 300** (+15% VAT), and **DPS/FDR BDT 0**.`
        );

      case 'ACCOUNT_OPEN':
        return pick(
          `Smart Savings অ্যাকাউন্টের প্রাথমিক জমা **৳৫০০** এবং সাধারণ অনুমোদন সময় **২ কর্মদিবস**।`,
          `Smart Savings initial deposit requirement is **BDT 500** with a standard **2 business days** processing time.`
        );

      case 'COMPLAINT_SUPPORT':
        return pick(
          `২৪/৭ হেল্পলাইন **16218** (বিদেশ থেকে **+88 09610016218**), ইমেইল **contactcenter@smartbank.com.bd**, অভিযোগ সমাধান সময় **২৪–৪৮ ঘণ্টা**।`,
          `24/7 Helpline: **16218** (overseas **+88 09610016218**), Email: **contactcenter@smartbank.com.bd**, ticket SLA: **24-48 hours**.`
        );
    }
  }

  if (resolvedPattern === 'YES_NO_RULE') {
    if (topic === 'TRANSFER' || topic === 'INTERBANK' || topic === 'KYC') {
      if (/(kyc|কেওয়াইসি|chara|ছাড়া|without|pending|পেন্ডিং)/i.test(m)) {
        return pick(
          `**না**, KYC **Approved** হওয়া ছাড়া আউটগোয়িং ফান্ড ট্রান্সফার বা ইন্টার-ব্যাংক ট্রান্সফার করা যায় না — আগে **My KYC** থেকে ভেরিফিকেশন সম্পন্ন করুন।`,
          `**No**, outgoing transfers strictly require **Approved** KYC status. Complete your **My KYC** verification first.`
        );
      }
      return pick(
        `**হ্যাঁ**, KYC **Approved** ও অ্যাকাউন্ট **Active** থাকলে Smart Banking-এ (ফ্রি) এবং ৬টি পার্টনার ব্যাংকে (BEFTN/NPSB/RTGS) টাকা পাঠাতে পারবেন।`,
        `**Yes**, with **Approved** KYC and Active status you can transfer free inside Smart Banking or to 6 Partner Banks via BEFTN/NPSB/RTGS.`
      );
    }
    if (topic === 'CARD_RENEW_REISSUE' || topic === 'CARD_SERVICE') {
      return pick(
        `**হ্যাঁ**, কার্ড হারানো/রি-ইস্যু (**৳৩৪৫**) অথবা ৫ বছর মেয়াদ শেষে রিনিউ করলে **কার্ড নম্বর ও CVC উভয়ই সম্পূর্ণ নতুন** হয় এবং নিরাপত্তা হিসেবে নতুন Card PIN সেট করতে হয়।`,
        `**Yes**, both Card Re-issue (**BDT 345**) and 5-Year Renewal generate a **brand-new 16-digit Card Number AND new CVC**, requiring a fresh Email OTP PIN setup.`
      );
    }
    if (topic === 'CARD_BLOCK_ACTIVATE') {
      return pick(
        `**না**, **Blocked** কার্ড নিজে অ্যাক্টিভ করা যায় না (কেবল নতুন ডেলিভার হওয়া Inactive কার্ড ড্যাশবোর্ডে অ্যাক্টিভ করা যায়)। চালু করতে **Service Request > Blocked Card Activation Request** জমা দিন।`,
        `**No**, Blocked cards cannot be self-activated (only newly delivered Inactive cards can). Submit **Blocked Card Activation Request** for officer approval.`
      );
    }
    if (topic === 'DOCUMENTS_REG' || topic === 'ACCOUNT_OPEN') {
      return pick(
        `**না**, একই NID, ইমেইল বা ফোন নম্বর দিয়ে একাধিক অ্যাকাউন্ট খোলা যাবে না এবং নিবন্ধনে তিনটি তথ্যই আলাদা হতে হবে।`,
        `**No**, duplicate NID, Email, or Phone numbers are blocked across accounts, and all three fields must be distinct.`
      );
    }
    if (topic === 'CLOSURE') {
      return pick(
        `**হ্যাঁ**, অ্যাকাউন্ট বন্ধ করার পরও পুরনো Customer ID দিয়ে **Account Closure** পেজের **Reopen Account** অপশনের মাধ্যমে পুনরায় অ্যাকাউন্ট চালু করা যায়।`,
        `**Yes**, you can reopen an account under your existing Customer ID anytime using **Reopen Account** on the Account Closure page.`
      );
    }
  }

  if (resolvedPattern === 'DOCUMENT_CHECKLIST') {
    if (topic === 'LOAN') {
      return pick(
        `**লোন আবেদনের প্রয়োজনীয় কাগজপত্র:**\n1. আবেদনকারীর NID / পাসপোর্ট ও ছবি\n2. পার্সোনাল গ্যারান্টরের NID ও ছবি\n3. সর্বশেষ ৬ মাসের ব্যাংক স্টেটমেন্ট (সর্বোচ্চ ১০MB)\n4. আয়ের প্রমাণ (Salary Slip / Job ID / Trade License)\n5. সাম্প্রতিক ইউটিলিটি বিল ও প্রযোজ্য ক্ষেত্রে e-TIN`,
        `**Required Documents for Loan Inquiry:**\n1. Applicant NID / Passport & recent photo\n2. Personal Guarantor NID & photo\n3. Last 6 months' Bank Statement (max 10MB)\n4. Income Proof (Salary Slip / Job ID / Trade License)\n5. Recent Utility Bill & e-TIN (if applicable)`
      );
    }
    if (topic === 'CLOSURE') {
      return pick(
        `**অ্যাকাউন্ট ক্লোজারের প্রয়োজনীয় ডকুমেন্টস:**\n1. অ্যাকাউন্ট হোল্ডারের NID কপি\n2. পোর্টালে অ্যাকাউন্ট ক্লোজার আবেদন ও সেটেলমেন্ট তথ্য\n3. অব্যবহৃত চেক পাতা ও ডেবিট কার্ড জমা প্রদান`,
        `**Account Closure Checklist:**\n1. Account Holder NID copy\n2. Closure submission & settlement preference in portal\n3. Surrender unused Cheque Leaves & Debit Card`
      );
    }
    return pick(
      `**অ্যাকাউন্ট খোলা / KYC ডকুমেন্টস:**\n1. আবেদনকারীর NID / পাসপোর্ট ও ২ কপি ছবি\n2. নমিনির NID ও ১ কপি ছবি\n3. সাম্প্রতিক ইউটিলিটি বিল (সর্বোচ্চ ৩ মাসের পুরোনো)\n4. আয়ের প্রমাণ (Salary Certificate / Trade License) ও স্বাক্ষর নমুনা\n*ফরম্যাট: JPG, PNG বা PDF (সর্বোচ্চ ৫MB)।*`,
      `**Account Opening / KYC Documents:**\n1. Applicant NID / Passport & 2 color photos\n2. Nominee NID & 1 photo\n3. Recent Utility Bill (within 3 months)\n4. Income Proof (Salary Certificate / Trade License) & Signature Specimen\n*Formats: JPG, PNG, or PDF (max 5MB).*`
    );
  }

  // MEDIUM single-topic guides
  switch (topic) {
    case 'OVERVIEW':
      return buildDetailedSections(pick, servicesList, resolvedTopics);

    case 'ECOMMERCE':
      return pick(
        `**SmartMart ডেমো ই-কমার্স শপিং ও পেমেন্ট নিয়ম (\`/ecommerce.html\`):**\n1. স্টোর থেকে পণ্য কার্টে যোগ করে আপনার Active ডেবিট কার্ড নম্বর, মেয়াদ (MM/YY) ও CVC দিন।\n2. পেমেন্ট ভেরিফিকেশন হিসেবে আপনার **৪-ডিজিট Card PIN** অথবা **ইমেইল OTP** বেছে নিন।\n3. কেনাকাটা সম্পন্ন হলে মূল অ্যাকাউন্ট ব্যালেন্স থেকে টাকা কাটবে ও নিবন্ধিত ইমেইলে **Thanks for Shopping!** আইটেমাইজড রিসিট যাবে।\n*দ্রষ্টব্য: PIN ভুলে গেলে চেকআউট থেকেই **Recovery PIN (Email OTP)** সেট করা যায়।*`,
        `**SmartMart Demo E-Commerce Shopping (\`/ecommerce.html\`):**\n1. Add items to your cart and enter your Active Debit Card number, expiry (MM/YY), and CVC.\n2. Authenticate via either your **4-digit Card PIN** or a **6-digit Email OTP**.\n3. Balance deducts immediately and an itemized **"Thanks for Shopping!"** receipt is emailed to you.\n*Tip: Use **Recovery PIN (Email OTP)** right at checkout if you forgot your PIN.*`
      );

    case 'CARD_PIN':
      return pick(
        `**ডেবিট কার্ড PIN সেট ও রিকভারি (Email OTP):**\n1. নতুন, রি-ইস্যু বা রিনিউ হওয়া কার্ড Active হলে **Dashboard / Profile > Debit Card** অথবা \`/ecommerce.html\`-এ যান।\n2. **Request OTP** ক্লিক করে নিবন্ধিত ইমেইলে যাওয়া ৬-ডিজিটের OTP দিয়ে আপনার পছন্দের ৪-ডিজিট **PIN সেট** করুন।\n3. **PIN ভুলে গেলে:** **Recovery PIN** অপশনে ক্লিক করে ইমেইল OTP বসালে সাথে সাথে নতুন PIN সেট হবে এবং কেনাকাটা চালু থাকবে।`,
        `**Debit Card PIN Setup & Recovery (Email OTP):**\n1. Once your card is Active, open **Dashboard / Profile** or \`/ecommerce.html\`.\n2. Click **Request OTP**, enter the 6-digit Email OTP, and save your 4-digit **Card PIN**.\n3. **Forgot PIN:** Click **Recovery PIN** anytime, verify with Email OTP, and set a new PIN immediately.`
      );

    case 'INTERBANK':
      return pick(
        `**অন্য ব্যাংকে (Inter-Bank) টাকা পাঠানোর ধাপ:**\n1. **Fund Transfer > Inter-Bank Transfer** ট্যাব খুলুন (প্রথমে KYC **Approved** থাকতে হবে)।\n2. ৬টি পার্টনার ব্যাংক (DBBL, BRAC, IBBL, Sonali, City, EBL) থেকে ব্যাংক, অ্যাকাউন্ট নম্বর ও চ্যানেল বেছে নিন (**BEFTN: ফ্রি**, **NPSB: ৳১০**, **RTGS: ৳১০০**)।\n3. পরিমাণ ও রেফারেন্স দিয়ে কনফার্ম করুন।\n\n*অন্য ব্যাংক থেকে Smart Banking-এ টাকা আনতে \`/other-bank-portal.html\` ব্যবহার করুন।*`,
        `**How to Transfer to Another Bank:**\n1. Open **Fund Transfer > Inter-Bank Transfer** (requires **Approved** KYC).\n2. Select Partner Bank (DBBL, BRAC, IBBL, Sonali, City, EBL), account number, and channel (**BEFTN: Free**, **NPSB: BDT 10**, **RTGS: BDT 100**).\n3. Confirm amount and reference.\n\n*Use \`/other-bank-portal.html\` to send funds from a Partner Bank into Smart Banking.*`
      );

    case 'TRANSFER':
      return pick(
        `**ফান্ড ট্রান্সফার করার নিয়ম:**\n1. **Fund Transfer** পেজে যান (KYC **Approved** থাকা আবশ্যক)।\n2. Smart Banking-এর মধ্যে পাঠাতে প্রাপকের অ্যাকাউন্ট নম্বর ও পরিমাণ দিন (**ফ্রি ৳০**, তাৎক্ষণিক)।\n3. অন্য ব্যাংকে পাঠাতে **Inter-Bank Transfer** ট্যাব ব্যবহার করুন (BEFTN ফ্রি / NPSB ৳১০ / RTGS ৳১০০)।`,
        `**How to Transfer Funds:**\n1. Go to **Fund Transfer** (KYC must be **Approved**).\n2. Enter recipient's Smart Banking account number & amount for an instant **Free (BDT 0)** transfer.\n3. Switch to **Inter-Bank Transfer** to send to Partner Banks (BEFTN Free / NPSB BDT 10 / RTGS BDT 100).`
      );

    case 'DEPOSIT':
      return pick(
        `**অ্যাকাউন্টে টাকা ডিপোজিট করার নিয়ম:**\n1. **Deposit Money** পেজে গিয়ে জমার পরিমাণ (ন্যূনতম **৳১০০**), প্রেরকের তথ্য ও মেথড (**Bank Transfer, bKash, Nagad, Rocket বা CDM**) লিখুন।\n2. ট্রানজ্যাকশন আইডি ও ডিপোজিট স্লিপের ছবি (JPG/PNG/PDF) আপলোড করে সাবমিট করুন।\n3. ব্যাংক অফিসার যাচাই করে অনুমোদন করলেই ব্যালেন্স যুক্ত হবে।`,
        `**How to Deposit Money:**\n1. Open **Deposit Money**, enter amount (min **BDT 100**), sender details, and method (**Bank Transfer, bKash, Nagad, Rocket, or CDM**).\n2. Enter transaction reference, upload slip photo, and submit.\n3. Balance updates as soon as an officer verifies the slip.`
      );

    case 'WITHDRAWAL':
      return pick(
        `**চেকের মাধ্যমে নগদ উত্তোলনের ধাপ:**\n1. **Withdraw Money** পেজে যান (অ্যাকাউন্ট Active ও পর্যাপ্ত ব্যালেন্স থাকতে হবে)।\n2. অব্যবহৃত চেক নম্বর, তারিখ, Payee নাম ও পরিমাণ লিখুন।\n3. স্বাক্ষরিত চেকের পাতার ছবি আপলোড করে জমা দিন — পেমেন্ট সম্পন্ন হলে রসিদ প্রিন্ট করতে পারবেন।`,
        `**How to Withdraw Cash via Cheque:**\n1. Go to **Withdraw Money** (requires Active account & sufficient balance).\n2. Enter an unused cheque number, date, payee name, and amount.\n3. Upload the signed cheque image and submit — print your official receipt once processed.`
      );

    case 'KYC':
      return pick(
        `**KYC যাচাই প্রক্রিয়া:**\n1. নিবন্ধনের পর অফিসার আপনার NID, ছবি, স্বাক্ষর ও ঠিকানার প্রমাণ যাচাই করেন (AI স্ক্যান সহ)।\n2. সংশোধন চাইলে **My KYC** থেকে পুনরায় স্পষ্ট ডকুমেন্ট আপলোড করুন।\n3. KYC **Approved** হলে স্টার্টার চেকবই, ডেবিট কার্ড ও ফান্ড ট্রান্সফার চালু হয়।`,
        `**KYC Verification Process:**\n1. Officers verify your uploaded NID, photo, signature, and address proof (assisted by AI Document Validation).\n2. If re-upload is needed, update documents in **My KYC**.\n3. **Approved** KYC unlocks outgoing transfers, starter cheque book, and debit card issuance.`
      );

    case 'AUTH_OTP':
      return pick(
        `**লগইন, ২FA OTP ও পাসওয়ার্ড রিসেট:**\n- **গ্রাহক লগইন:** \`/login.html\`\n- **ব্যাংক অফিসার লগইন:** \`/admin-login.html\` (ইমেইলে ৬-ডিজিটের OTP যায়; মেয়াদ ১০ মিনিট, সর্বোচ্চ ৫ বার চেষ্টা)\n- **পাসওয়ার্ড রিসেট:** লগইন পেজের **Forgot Password** ব্যবহার করে ইমেইল OTP দিয়ে রিসেট করা যায়।`,
        `**Login, 2FA OTP & Password Reset:**\n- **Customers:** Sign in at \`/login.html\`.\n- **Bank Officers:** Sign in at \`/admin-login.html\` using 6-digit Email 2FA OTP (10-min expiry, max 5 tries).\n- **Forgot Password:** Reset anytime via Email OTP on the login page.`
      );

    case 'CLOSURE':
      return pick(
        `**অ্যাকাউন্ট ক্লোজার ও পুনরায় চালু (Reopen):**\n1. **Account Closure** পেজ থেকে কারণ ও সেটেলমেন্ট মাধ্যম জানিয়ে আবেদন করুন ও অব্যবহৃত চেক/কার্ড জমা দিন।\n2. ক্লোজিং ফি: **সেভিংস ৳২০০**, **কারেন্ট ৳৩০০** (+১৫% ভ্যাট), **DPS/FDR ৳০**।\n3. পরবর্তীতে পুরনো Customer ID দিয়ে **Reopen Account** থেকে আবার চালু করতে পারবেন।`,
        `**Account Closure & Reopening:**\n1. Submit closure reason & settlement choice on **Account Closure** and surrender unused cheques/card.\n2. Closure fee: **Savings BDT 200**, **Current BDT 300** (+15% VAT), **DPS/FDR BDT 0**.\n3. Reopen anytime with your existing Customer ID via **Reopen Account**.`
      );

    case 'CARD_BLOCK_ACTIVATE':
      return pick(
        `**কার্ড ব্লক ও পুনরায় অ্যাক্টিভেশন:**\n1. কার্ড হারালে সাথে সাথে **Dashboard / Profile** থেকে **Block Card** ক্লিক করুন (হেল্পলাইন **16218**)।\n2. ব্লক হওয়া কার্ড পুনরায় চালু করতে **New Service Request > Blocked Card Activation Request** দিয়ে কারণ লিখুন।\n3. নতুন কার্ড নিতে **Card Replacement Request** করুন (**৳৩৪৫** — নতুন কার্ড নম্বর ও CVC সহ)।`,
        `**Card Block & Reactivation:**\n1. Click **Block Card** immediately in **Dashboard / Profile** (or call **16218**).\n2. To reactivate a Blocked card, submit **New Service Request > Blocked Card Activation Request** with comments.\n3. Or apply for **Card Replacement Request** (**BDT 345**, new card number & CVC).`
      );

    case 'CHEQUE_BOOK':
      return pick(
        `**চেকবই সেবা (Cheque Book):**\n- নতুন KYC-অনুমোদিত অ্যাকাউন্টে **১০ পাতার স্টার্টার চেকবই ফ্রি** ইস্যু হয়।\n- পাতা শেষ হলে **New Service Request > Cheque Book Request** দিন (**৳৩৪৫**, অথবা কার্ড রি-ইস্যুসহ বান্ডেল **৳৬৯০**)।`,
        `**Cheque Book Service:**\n- New KYC-approved accounts get a **10-leaf starter Cheque Book FREE**.\n- Order extra books via **New Service Request > Cheque Book Request** (**BDT 345**, or **BDT 690** bundled with Card Re-issue).`
      );

    case 'CARD_RENEW_REISSUE':
    case 'CARD_SERVICE':
      return pick(
        `**ডেবিট কার্ড লাইফসাইকেল (পিন, রি-ইস্যু, রিনিউয়াল ও চার্জ):**\n- **স্টার্টার কার্ড ও PIN:** ৫ বছর মেয়াদী ফ্রি কার্ড। ডেলিভারির পর অ্যাক্টিভ করে **ইমেইল OTP দিয়ে ৪-ডিজিট PIN সেট** করুন; ভুলে গেলে **Recovery PIN** দিয়ে রিসেট করা যায়।\n- **হারানো / রি-ইস্যু (৳৩৪৫) ও ৫ বছর পর রিনিউয়াল:** উভয় ক্ষেত্রেই **নতুন ১৬-ডিজিট কার্ড নম্বর ও নতুন CVC** তৈরি হয় (+নতুন PIN সেট করতে হয়)।\n- **বার্ষিক চার্জ (৳৬৯০/বছর):** ব্যালেন্স কম থাকলে শুধু কার্ড কেনাকাটা বন্ধ থাকবে, বাকি সব সেবা চলবে।`,
        `**Debit Card Lifecycle (PIN, Re-issue, Renewal & Annual Fee):**\n- **Starter Card & PIN:** FREE 5-year card; set 4-digit **PIN via Email OTP** after activation, or reset via **Recovery PIN**.\n- **Lost Re-issue (BDT 345) & 5-Year Renewal:** Both generate a **brand-new 16-digit Card Number & new CVC** (requiring fresh Email OTP PIN setup).\n- **Yearly Fee (BDT 690/yr):** Purchases pause until BDT 690 is deposited while other banking services stay active.`
      );

    case 'LOAN':
      return pick(
        `**Smart Banking PLC লোন নিয়ম ও কর্মসূচি:**\n- **রিটেইল/পার্সোনাল লোন যোগ্যতা:** আবেদনকারীর বয়স **২২–৬৫ বছর**, নিয়মিত আয়, ১ জন গ্যারান্টর, ৬ মাসের ব্যাংক স্টেটমেন্ট ও পরিষ্কার CIB (৬০ দিনের মধ্যে)।\n- **CMSME লোন স্কিম:** **স্মার্ট সহজ** (জামানতবিহীন ৳১ কোটি, ২–৫ বছর), **সম্ভাবনা** (৳১ কোটি, ৩০–৫০% FDR লিয়েন), **সম্পদ** (৳৫ কোটি), **ইমারত** (৳১০ কোটি), **আঁচল ঋণ** (নারী উদ্যোক্তা ৳৫০ লাখ), **স্মার্ট চলতি** (CC/OD/SOD ৯০%)।\n- **আবেদন:** **New Service Request > Loan Service Inquiry** পেজ থেকে কাগজপত্র আপলোড করুন।`,
        `**Smart Banking PLC Loans & Eligibility:**\n- **Retail Loan Requirements:** Applicant age **22-65 years**, verifiable income, 1 Personal Guarantor, 6-month bank statement, clean CIB (<=60 days).\n- **CMSME Schemes:** **Smart Shahaj** (unsecured up to 1 Cr, 2-5 yr tenure), **Shombhabona** (1 Cr, 30-50% FDR), **Sampad** (5 Cr), **Emarat** (10 Cr), **Anchol Rin** (50 Lac women entrepreneurs), **Smart Chalti** (CC/OD/SOD up to 90%).\n- **Apply:** Submit via **New Service Request > Loan Service Inquiry**.`
      );

    case 'DPS_FDR':
      return pick(
        `**ডিপিএস (DPS) ও এফডিআর (FDR) সুবিধা:**\n- **ডিপিএস (DPS):** মাসিক সর্বনিম্ন **৳৫০০** কিস্তিতে **১–১০ বছর** মেয়াদী সঞ্চয়; মেয়াদ শেষে চক্রবৃদ্ধি মুনাফা ও ক্লোজিং ফি **৳০**।\n- **এফডিআর (FDR):** ন্যূনতম **৳১০,০০০** এককালীন জমায় **১ মাস–১+ বছর** মেয়াদ; মাসিক/ত্রৈমাসিক বা মেয়াদান্তে মুনাফা ও বিপরীতে **৮০%–৯০% লোন/SOD** সুবিধা (ক্লোজিং ফি **৳০**)।`,
        `**DPS & FDR Deposit Schemes:**\n- **DPS:** Monthly deposits from **BDT 500/mo** over **1-10 years**, earning compounded maturity returns with **BDT 0** closure fee.\n- **FDR:** Minimum lump-sum **BDT 10,000** (**1 month-1+ yr**) with monthly/quarterly/maturity profit payout, up to **80%-90% loan-against-FDR (SOD)**, and **BDT 0** closure fee.`
      );

    case 'COMPLAINT_SUPPORT':
      return pick(
        `**অভিযোগ ও ২৪/৭ সাপোর্ট:**\n- **Complaints / Support** মেনু থেকে টিকেট সাবমিট করুন (সমাধান ২৪–৪৮ ঘণ্টা)।\n- হেল্পলাইন: **16218** (+88 09610016218) | ইমেইল: **contactcenter@smartbank.com.bd**।`,
        `**Complaints & 24/7 Support:**\n- Submit a support ticket under **Complaints / Support** (24-48h SLA).\n- 24/7 Helpline: **16218** (+88 09610016218) | Email: **contactcenter@smartbank.com.bd**.`
      );

    case 'ACCOUNT_OPEN':
      return pick(
        `**নতুন অ্যাকাউন্ট খোলার নিয়ম:**\n1. \`/register.html\` বা **New Service Request > Account Opening** পূরণ করুন (Smart Savings প্রাথমিক জমা **৳৫০০**)।\n2. অনন্য ইমেইল, মোবাইল ও NID সহ ছবি, নমিনির তথ্য, ইউটিলিটি বিল ও আয়ের প্রমাণ দিন।\n3. অফিসার KYC অনুমোদন করলেই ফ্রি স্টার্টার কার্ড ও ১০ পাতার চেকবই ইস্যু হবে।`,
        `**How to Open an Account:**\n1. Apply via \`/register.html\` or **New Service Request > Account Opening** (Smart Savings initial deposit **BDT 500**).\n2. Provide unique Email, Phone, NID plus photos, Nominee info, Utility Bill, and Income Proof.\n3. Once KYC is Approved, your starter Debit Card & 10-leaf Cheque Book are issued free.`
      );

    case 'DOCUMENTS_REG':
      return pick(
        `**ডকুমেন্ট আপলোড ও NID নিয়ম:**\n- ফরম্যাট: **JPG, PNG বা PDF** (সর্বোচ্চ **৫MB**; ব্যাংক স্টেটমেন্ট **১০MB**)।\n- নিবন্ধনে ইমেইল, মোবাইল ও NID আলাদা এবং অদ্বিতীয় হতে হবে।`,
        `**Document & NID Rules:**\n- Formats: **JPG, PNG, or PDF** (max **5MB**; bank statement **10MB**).\n- Registration Email, Phone, and NID must be unique and distinct.`
      );

    case 'ADMIN_AI':
      return pick(
        `**অ্যাডমিন ও AI সুবিধা:**\n- **অ্যাডমিন ওয়ার্কস্পেস:** \`/admin-login.html\` (ইমেইল ২FA OTP), KYC, ডিপোজিট, উইথড্রয়াল, সার্ভিস আবেদন, কার্ড ও চেকবই ডেস্ক, অ্যাকাউন্ট ক্লোজার, অডিট লগ এবং CSV রিপোর্ট।\n- **AI ভ্যালিডেশন:** ডকুমেন্টের Readability, Completeness, Confidence স্কোর ও স্বয়ংক্রিয় সারসংক্ষেপ তৈরি করে।`,
        `**Admin & AI Features:**\n- **Officer Workspace:** Email 2FA OTP login (\`/admin-login.html\`), KYC, Deposits, Withdrawals, Requests, Cards & Cheques Desk, Closure Queue, Audit Logs, and CSV Reports.\n- **AI Validation:** Evaluates document readability, completeness, confidence score, and executive summaries.`
      );

    case 'CONCEPT':
      if (m.includes('cib')) {
        return pick(
          `**CIB রিপোর্ট:** বাংলাদেশ ব্যাংকের Credit Information Bureau রেকর্ড। স্মার্ট ব্যাংকিং লোনের জন্য ৬০ দিনের মধ্যে পরিষ্কার CIB থাকা আবশ্যক।`,
          `**CIB Report:** Credit Information Bureau history from Bangladesh Bank. Loans require a clean CIB report issued within 60 days.`
        );
      }
      if (m.includes('dbr')) {
        return pick(
          `**DBR (Debt Burden Ratio):** মাসিক আয়ের কত অংশ ঋণের কিস্তিতে যায় তার অনুপাত (আমাদের নীতিমালায় সীমা **৫৫%–৭০%**)।`,
          `**DBR (Debt Burden Ratio):** Percentage of monthly income going toward debt EMIs (policy limit: **55%-70%**).`
        );
      }
      return pick(
        `**মুদ্রাস্ফীতি (Inflation):** সময়ের সাথে পণ্য ও সেবার দাম বেড়ে অর্থের ক্রয়ক্ষমতা কমে যাওয়া; কেন্দ্রীয় ব্যাংক নীতি-সুদের হারের মাধ্যমে এটি নিয়ন্ত্রণ করে।`,
        `**Inflation:** A sustained rise in general price levels over time reducing money's purchasing power, managed via central bank policy rates.`
      );
  }

  return pick(
    `ধন্যবাদ${userName ? ` ${userName}` : ''}। অনুগ্রহ করে প্রশ্নটি আরেকটু নির্দিষ্ট করে লিখুন — যেমন: **"লোন নিতে কত বয়স লাগবে?"**, **"পোর্টালে কী কী সেবা ও সুবিধা আছে?"**, **"FDR ও DPS বিস্তারিত বলো"** বা **"আমার ব্যালেন্স কত?"**।`,
    `Thank you${userName ? `, ${userName}` : ''}. Please ask any specific or detailed question — e.g. **"What is the loan age limit?"**, **"What services & facilities are available?"**, **"Explain FDR & DPS"**, or **"What is my balance?"**.`
  );
}

module.exports = {
  triggerAIValidation,
  getDocumentAIResults,
  getRequestAISummary,
  chatWithAIAssistant,
  _internals: {
    resolveChatLanguage,
    detectTopics,
    classifyQuestionPattern,
    classifyQuestionScope,
    getPatternDirective,
    buildBankingSystemPrompt,
    verifyLLMReplyQuality,
    generateContextualBankingReply,
    DEFAULT_SERVICES_CATALOG,
  },
};
