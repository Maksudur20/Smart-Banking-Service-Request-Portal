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

/**
 * Interactive AI Banking Assistant Chat Endpoint
 * Answers queries from the floating bottom-right AI Assistant widget
 */
/**
 * Detects whether the user wrote in Bangla script, Romanized Banglish, or English.
 * Replies match the user's written question language rather than forcing a mismatched toggle.
 */
function detectChatLanguageMode(message, uiLang = 'bn') {
  const msg = String(message || '').trim();
  if (/[\u0980-\u09FF]/.test(msg)) {
    return 'bn';
  }

  const banglishRe = /\b(kivabe|kibhabe|kemne|keno|koto|kothay|kobe|kokhon|kar|ki\s+ki|lagbe|lage|parbo|parbe|parben|korbo|korte|korle|chai|chay|taka|tk|nibo|pathabo|pathate|pathano|tulbo|tulte|tola|joma|bondho|khola|kholar|khulbo|khulbe|harai|harie|hariye|churi|ache|ase|nai|nei|hobe|debo|dibo|amar|amader|apnar|apni|bohi|boi|asche|asbe|jacche|hocche|hoise|hoy|holo|bujhso|bujhte|janaben|bolo|bolun|kagoj|kagojpotro|dorkar|somossa|shomossa|ovijog|niyom|niom|kina|naki|ekta|ekhon|ar\s+ki|tumi|tui|bhalo|valo|sob|shob|hishab)\b/i;
  if (banglishRe.test(msg)) {
    return 'banglish';
  }

  // Short ambiguous greetings follow active UI toggle; clear English sentences stay English
  const tokens = msg.split(/\s+/).filter(Boolean);
  if (tokens.length <= 3 && /^(hi|hello|hey|help|ok|thanks|thank\s+you)$/i.test(msg)) {
    return uiLang === 'bn' ? 'bn' : 'en';
  }

  return 'en';
}

/**
 * Classifies the structural question pattern so replies mirror what the user actually asked.
 */
function classifyQuestionPattern(message) {
  const m = String(message || '').toLowerCase().trim();
  const wordCount = m.split(/\s+/).filter(Boolean).length;

  const isGreeting = wordCount <= 3 && /^(hi|hello|hey|help|কেমন আছেন|কেমন|হ্যাল+ও|হাই|সালাম|নমস্কার)\b/i.test(m);
  if (isGreeting) return 'GREETING';

  // Distinguish actual execution commands ("send 500 to X now") from how-to questions ("how to send money?")
  const isQuestionForm = /\?|^(how|what|why|when|where|can|could|is|do|does|which)\b|(কীভাবে|কিভাবে|কেন|কত|কী\s*কী|কি\s*কি|পারব|যাবে|নিয়ম|kivabe|kibhabe|keno|koto|lagbe|parbo|kina|niyom)/i.test(m);
  const asksBotToMoveMoney = !isQuestionForm &&
    /(পাঠিয়ে\s*দাও|পাঠাও|তুলে\s*দাও|উত্তোলন\s*করো|ট্রান্সফার\s*করে\s*দাও|টাকা\s*দাও|ব্যালেন্স\s*বাড়া|send\s+\d+|transfer\s+\d+|withdraw\s+\d+|deduct\s+\d+|add\s+\d+\s+to)/i.test(m);
  if (asksBotToMoveMoney) return 'TRANSACTION_EXECUTION';

  // Asking about user's own live balance, KYC, account, card, or status
  const asksOwnAccount =
    /\b(my|amar|আমাদের|আমার)\b/i.test(m) &&
    /(balance|ব্যালেন্স|taka|টাকা|kyc|কেওয়াইসি|status|স্ট্যাটাস|card|কার্ড|account|অ্যাকাউন্ট|cheque|চেক|profile|প্রোফাইল|active|blocked|closed)/i.test(m);
  const asksBalanceDirectly = /(ব্যালেন্স\s*কত|কত\s*টাকা\s*আছে|balance\s*(koto|check)|check\s*balance|kyc\s*(status|অবস্থা))/i.test(m);
  if ((asksOwnAccount || asksBalanceDirectly) && !/(নিয়ম|খুল|খোলা|open|close|বন্ধ|fee|ফি|চার্জ|kivabe|কীভাবে|how\s+to|transfer|পাঠা)/i.test(m)) {
    return 'PERSONAL_STATUS';
  }

  if (/(\bvs\.?\b|\bversus\b|difference|compare|পার্থক্য|কোনটা\s*ভালো|তুলনা|better\s+than)/i.test(m)) {
    return 'COMPARISON';
  }

  if (/(document|documents|docs|checklist|papers?|কী\s*কী\s*(কাগজ|ডকুমেন্ট)|কি\s*কি\s*(কাগজ|ডকুমেন্ট)|কাগজপত্র|kagoj|ki\s+ki\s+lagbe|documents?\s+(required|needed|lagbe))/i.test(m)) {
    return 'DOCUMENT_CHECKLIST';
  }

  if (/(why|error|fail|failed|unable|can'?t|cannot|not\s+working|issue|problem|reject|rejected|হচ্ছে\s*না|যাচ্ছে\s*না|আসছে\s*না|পারছি\s*না|মিলছে\s*না|কেন|সমস্যা|বাতিল|আটকে|keno|hocche\s*na|jacche\s*na|asche\s*na|parsi\s*na|somossa|dekhay)/i.test(m)) {
    return 'TROUBLESHOOT_WHY';
  }

  const asksFeeOrFact =
    /(কত|ফি|চার্জ|ভ্যাট|সর্বনিম্ন|সর্বোচ্চ|সীমা|কয়\s*দিন|সময়|হেল্পলাইন|নম্বর|koto|fee|fees|charge|charges|vat|cost|minimum|maximum|limit|days|how\s+much|how\s+long|how\s+many|helpline|hotline|phone|number|email)/i.test(m) &&
    !/(কীভাবে|কিভাবে|how\s+to|steps|process|নিয়ম|প্রক্রিয়া|kivabe)/i.test(m);
  if (asksFeeOrFact) return 'DIRECT_FEE_LIMIT_FACT';

  if (/^(can\s+i|could\s+i|is\s+it|is\s+there|do\s+i|does\s+|will\s+|are\s+)/i.test(m) || /(পারব\s*কি|পারবো\s*কি|যাবে\s*কি|হবে\s*কি|সম্ভব\s*কি|করা\s*যায়\s*কি|দেওয়া\s*হয়\s*কি|parbo\s*kina|jabe\s*kina|hobe\s*kina|kora\s+jabe|kora\s+jai)/i.test(m)) {
    return 'YES_NO_RULE';
  }

  if (/(how\s+to|how\s+can\s+i|how\s+do\s+i|steps|process|procedure|কীভাবে|কিভাবে|কেমনে|নিয়ম|প্রক্রিয়া|উপায়|কোথা\s*থেকে|কোথায়|kivabe|kibhabe|kemne|niyom|niom)/i.test(m)) {
    return 'STEP_BY_STEP_HOWTO';
  }

  return 'GENERAL_OR_CONCEPT';
}

function getPatternDirective(pattern, langMode) {
  const directives = {
    GREETING: 'Reply in 1-2 brief, welcoming sentences inviting any question. No filler.',
    TRANSACTION_EXECUTION: 'Refuse direct chat execution politely for security, then give the exact portal menu steps to perform it safely.',
    PERSONAL_STATUS: 'Answer using ONLY the provided [LOGGED-IN USER ACCOUNT CONTEXT] values directly in 3-5 short bullet lines (or ask guest to log in first).',
    DIRECT_FEE_LIMIT_FACT: 'ANSWER PATTERN: SHORT DIRECT FACT. State the exact BDT figure, fee, limit, time, or hotline in the VERY FIRST sentence. Maximum 3 concise lines total. Do NOT add unrelated loan tables or generic guides.',
    YES_NO_RULE: 'ANSWER PATTERN: YES / NO + RULE. Start strictly with Yes/No (or হ্যাঁ/না), followed by 1 concise sentence explaining the policy and 1 brief action line.',
    COMPARISON: 'ANSWER PATTERN: COMPARISON. Use a compact comparison list or small Markdown table highlighting fee, speed, limit, and when to choose each option.',
    DOCUMENT_CHECKLIST: 'ANSWER PATTERN: CHECKLIST. Provide a clean numbered checklist of ONLY the required documents plus file format/size limit (JPG/PNG/PDF, max 5MB; statements 10MB).',
    TROUBLESHOOT_WHY: 'ANSWER PATTERN: DIAGNOSIS & FIX. Check [LOGGED-IN USER ACCOUNT CONTEXT] first (e.g. KYC status, Closed status, Blocked card). List top likely causes and exact fix steps.',
    STEP_BY_STEP_HOWTO: 'ANSWER PATTERN: STEP-BY-STEP GUIDE. Give 3-6 crisp numbered steps referencing exact portal menus and button names.',
    GENERAL_OR_CONCEPT: 'ANSWER PATTERN: DIRECT & PROPORTIONAL. Match the depth and scope of the question concisely without dumping irrelevant portal policies or follow-up questionnaires.',
  };

  const langRule = langMode === 'bn'
    ? 'LANGUAGE: Respond strictly in clear, natural Bengali (বাংলা).'
    : langMode === 'banglish'
      ? 'LANGUAGE: The user wrote in Banglish (Romanized Bengali). Respond in clear natural Banglish matching their style (keeping English menu/button names clear).'
      : 'LANGUAGE: Respond strictly in clear, natural English (do NOT switch to Bangla).';

  return `${directives[pattern] || directives.GENERAL_OR_CONCEPT}\n${langRule}`;
}

function buildUserContextNote(user) {
  if (!user || user.role === 'GUEST') {
    return '[USER CONTEXT]: Guest visitor (not logged in). For personal balance/KYC/status questions, tell them to log in at /login.html first.';
  }
  if (user.role === 'ADMIN') {
    return `[USER CONTEXT]: Logged-in Bank Officer/Admin (${user.full_name}, Staff Ref: ${user.staff_reference || 'N/A'}, Department: ${user.department || 'Operations'}).`;
  }
  const bal = Number(user.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `[USER CONTEXT]: Logged-in Customer (${user.full_name}), A/C: ${user.account_number || 'Pending'}, Type: ${user.account_type || 'Savings'}, Balance: BDT ${bal}, KYC Status: ${user.kyc_status || 'Pending'}${user.kyc_rejection_reason ? ` (Rejection reason: ${user.kyc_rejection_reason})` : ''}, Account Status: ${user.account_operational_status || 'Restricted'}, Card Status: ${user.card_status || 'Not Issued'}, Cheque Leaves Remaining: ${user.cheque_book_leaves_remaining ?? 0}.`;
}

/**
 * Interactive AI Banking Assistant Chat Endpoint
 * Answers queries from the floating bottom-right AI Assistant widget
 */
async function chatWithAIAssistant(req, res, next) {
  try {
    const { message, conversationHistory = [], history = [], language = 'bn' } = req.body;
    const user = req.user || { full_name: 'Guest Customer', role: 'GUEST' };

    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, message: t(req, 'বার্তা লেখা আবশ্যক।', 'Message is required.') });
    }

    const langMode = detectChatLanguageMode(message, language);
    const pattern = classifyQuestionPattern(message);
    const patternDirective = getPatternDirective(pattern, langMode);
    const userContextNote = buildUserContextNote(user);

    const systemPrompt = `You are the official AI Banking Assistant for Smart Banking PLC Bangladesh.
Answer every question accurately, concisely, and strictly matching the user's question pattern and language.

1. EXACT SMART BANKING PORTAL FACTS (NEVER GUESS OR INVENT DIFFERENT FEES):
- Same-Bank Fund Transfer ("Fund Transfer"): BDT 0 (Free), instant real-time transfer between Smart Banking PLC accounts. Requires KYC Status = "Approved" and Active account status.
- Inter-Bank Fund Transfer ("Fund Transfer > Inter-Bank Transfer"): Transfers to Partner Banks (Sonali Bank, Dutch-Bangla Bank, BRAC Bank, Islami Bank, City Bank). Exact clearing channel fees: BEFTN = BDT 0 (Free), NPSB = BDT 10, RTGS = BDT 100. Requires KYC Status = "Approved". Partner banks can also send funds into Smart Banking PLC via /other-bank-portal.html.
- Deposit Money ("Deposit Money"): Customer enters amount, sender info, transaction ID, and uploads deposit slip/receipt (JPG/PNG/PDF). Officer verification credits balance.
- Cash Withdrawal ("Withdraw Money"): Cheque-based withdrawal (cheque number cannot reuse an active/paid leaf, payee name, date, amount, cheque photo). Official receipt printable after payment. Closed/Suspended accounts cannot withdraw.
- New Account & Registration (/register.html): Smart Savings initial deposit info BDT 500. Email, Phone Number, and National ID (NID) are ALL mandatory, must be unique across existing accounts, and CANNOT be identical to each other. Password minimum 6 characters. Required docs: NID, 2 photos, Nominee NID & 1 photo, recent Utility Bill, Income Proof.
- KYC Verification ("KYC Verification"): Pending -> Officer reviews -> Approved/Rejected. Re-upload rejected docs in KYC page. Transfers require "Approved" KYC.
- Debit Card & Cheque Book Lifecycle:
  * Starter Kit on KYC Approval: 10-leaf Starter Cheque Book + Starter Debit Card (5-year validity) are FREE. Branch Ready & Delivery emails are sent automatically.
  * Yearly Debit Card Charge: Every Debit Card has an annual maintenance charge of BDT 690 per year after 1 calendar year from issuance. If BDT 690 is not available in the account at anniversary, everything else on the account stays normal, but card purchases/shopping remain blocked until BDT 690 is deposited & collected automatically.
  * 5-Year Validity & Card Renewal ("CARD_RENEW"): Debit Cards have a 5-year expiry. Upon 5-year renewal, BOTH the exact same 16-digit Card Number AND exact same CVC remain unchanged ("renewal keeps same number and same CVC"), only validity extends by +5 years.
  * Self-Service Card Control (Dashboard / Profile): View card number & CVC (after delivery), activate delivered card, test card purchase/shopping, or instantly "Block Card" if lost/stolen. Blocked cards CANNOT be self-activated; customer must submit Service Request "Blocked Card Activation Request" with a comment for Officer reactivation.
  * Re-issue / Lost Replacement & Cheque Fees: Lost/Damaged Card Re-issue ("CARD_REPLACE") fee = BDT 345 (requires >= BDT 345 balance; follows normal review/pickup/delivery process; keeps exact SAME Card Number and changes ONLY the CVC). CVC rotates ONLY on Re-issue, NOT on Renewal. Additional Cheque Book = BDT 345. Card + Cheque Book Bundle = BDT 690.
- Service Requests ("New Service Request"): Account Opening (ACC_OPEN), Account/Nominee Update (ACC_UPDATE - write details in comment box), New Card (CARD_NEW), Card Replacement (CARD_REPLACE), Cheque Book (CHEQUE_BOOK), Internet/Mobile Banking, Loan Inquiry, KYC Verify, Fund Transfer Query. Document uploads: JPG/PNG/PDF max 5MB (Bank Statement max 10MB).
- Account Closure & Reopening ("Account Closure"): Submit reason + settlement method, return unused cheque book & debit card, settle dues. Fee: Savings BDT 200, Current BDT 300 + 15% VAT (DPS/FDR BDT 0). Closed accounts can be reopened via "Reopen Account" with existing Customer ID.
- Auth, 2FA & Password: Admin login (/admin-login.html) uses 6-digit Email OTP (10 min expiry, max 5 attempts). Forgot Password uses Email OTP on /login.html or /admin-login.html.
- CMSME & Retail Loans (PPG 2024): Smart Shahaj (unsecured up to BDT 1 Crore, 2-5 yrs, 3-5 yrs business age), Smart Shombhabona (10 Lac-1 Cr, 30-50% FDR), Smart Sampad (up to 5 Cr asset/machinery, LTV 60-80%), Smart Emarat (up to 10 Cr building construction/renovation), Anchol Rin (unsecured up to 50 Lac for Women Entrepreneurs), Smart Chalti (Working capital CC/OD/LC/LTR/Time Loan/SOD up to 90%). Requires clean CIB (<60 days) and DBR <= 55%-70%. Retail Personal Loan: age 22-65 + guarantor + 6-month bank statement.
- Complaints & Hotline: "Complaints / Support" ticket SLA 24-48 hours. 24/7 Helpline: 16218 (abroad +88 09610016218), email: contactcenter@smartbank.com.bd.

2. SECURITY RULES:
- Never execute financial transactions (transfer, withdraw, add/deduct balance) via chat.
- Never reveal passwords, OTPs, PINs, or other customers' data.
- Never open with religious/filler greetings (e.g., no "নমস্কার", "আসসালামু আলাইকুম").

3. ${userContextNote}

4. ${patternDirective}`;

    if (isOpenRouterConfigured) {
      const rawHistory = Array.isArray(conversationHistory) && conversationHistory.length > 0
        ? conversationHistory
        : (Array.isArray(history) ? history : []);

      const cleanHistory = rawHistory
        .slice(-8)
        .map(m => {
          const role = (m.role === 'assistant' || m.sender === 'assistant' || m.sender === 'bot') ? 'assistant' : 'user';
          const content = m.content || m.text || '';
          return { role, content: String(content).trim() };
        })
        .filter(m => m.content);

      const messages = [
        { role: 'system', content: systemPrompt },
        ...cleanHistory,
        { role: 'user', content: message.trim() }
      ];

      const preferredModel = process.env.OPENROUTER_MODEL || 'google/gemma-4-26b-a4b-it:free';
      const modelsToTry = [...new Set([
        preferredModel,
        'google/gemma-4-26b-a4b-it:free',
        'nvidia/nemotron-3.5-lightning:free',
        'nvidia/nemotron-3.5-super-vl:free',
        'google/gemma-4-31b-it:free',
        'openrouter/free',
      ])];

      for (const modelCandidate of modelsToTry) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8500);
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
              max_tokens: 1400,
              temperature: 0.35,
              reasoning: { effort: 'none' },
            })
          });

          if (openRouterRes.ok) {
            const aiData = await openRouterRes.json();
            const choice = aiData.choices?.[0];
            const reply = choice?.message?.content;
            // Reject truncated mid-sentence responses so user never receives cut-off answers
            if (reply && reply.trim() && choice?.finish_reason !== 'length') {
              return res.json({
                success: true,
                reply: reply.trim(),
                model: aiData.model || modelCandidate,
                pattern,
                langMode,
              });
            }
          }
        } catch (modelErr) {
          console.warn(`[OpenRouter] Model ${modelCandidate} skipped:`, modelErr.message);
        } finally {
          clearTimeout(timer);
        }
      }
    }

    // High quality pattern-matched banking intelligence fallback
    const reply = generateContextualBankingReply(message, user, langMode, pattern);
    res.json({
      success: true,
      reply,
      model: 'smartbank/assistant-v2',
      pattern,
      langMode,
    });
  } catch (err) {
    next(err);
  }
}

function detectTopic(m) {
  // Specific topics before broad "account" / "card" matches
  if (/(interbank|inter-bank|partner\s*bank|other\s*bank|npsb|beftn|rtgs|sonali|brac|dbbl|dutch|islami|city\s*bank|ইন্টার.?ব্যাংক|অন্য\s*ব্যাংক|পার্টনার\s*ব্যাংক|onno\s*bank|other\s*bank)/i.test(m)) {
    return 'INTERBANK';
  }
  if (/(deposit|slip|cash\s*in|joma|টাকা\s*জমা|ডিপোজিট|স্লিপ|জমা)/i.test(m)) {
    return 'DEPOSIT';
  }
  if (/(withdraw|withdrawal|cash\s*out|উত্তোলন|টাকা\s*তুল|তুলব|তুলতে|ক্যাশ\s*আউট|tulbo|tulte|tola)/i.test(m)) {
    return 'WITHDRAWAL';
  }
  if (/(transfer|send\s*money|fund\s*transfer|p2p|ট্রান্সফার|পাঠা|পাঠাতে|পাঠাব|ফান্ড|pathabo|pathate|pathano)/i.test(m)) {
    return 'TRANSFER';
  }
  if (/(close|closing|closure|reopen|বন্ধ|ক্লোজ|পুনরায়\s*খুল|bondho|kloj)/i.test(m)) {
    return 'CLOSURE';
  }
  if (/(block|lost|stolen|harie|harai|hariye|churi|reactivate|activate\s*card|হারিয়ে|চুরি|ব্লক|অ্যাক্টিভ|সক্রিয়)/i.test(m)) {
    return 'CARD_BLOCK_ACTIVATE';
  }
  if (/(cheque|check|bohi|boi|চেকবই|চেক\s*বই|চেকের\s*পাতা|চেক)/i.test(m)) {
    return 'CHEQUE_BOOK';
  }
  if (/(card|debit|credit|replacement|কার্ড|রিপ্লেসমেন্ট|ডেবিট)/i.test(m)) {
    return 'CARD_SERVICE';
  }
  if (/(kyc|কেওয়াইসি|ভেরিফাই|ভেরিফিকেশন|approve|approved|অ্যাপ্রুভ)/i.test(m)) {
    return 'KYC';
  }
  if (/(otp|2fa|password|forgot|reset|login|লগইন|ওটিপি|পাসওয়ার্ড|ভুলে)/i.test(m)) {
    return 'AUTH_OTP';
  }
  if (/(shahaj|shombhabona|sampad|emarat|anchol|chalti|cmsme|msme|sme|loan|rin|emi|লোন|ঋণ|শাহজ|সম্ভাবনা|সম্পদ|চলতি|আঁচল|ইমারত)/i.test(m)) {
    return 'LOAN';
  }
  if (/(dps|fdr|ডিপিএস|এফডিআর|মেয়াদী|স্থায়ী\s*আমানত)/i.test(m)) {
    return 'DPS_FDR';
  }
  if (/(complaint|dispute|atm|helpline|hotline|16218|support|অভিযোগ|সমস্যা|হেল্পলাইন|যোগাযোগ|ovijog|somossa)/i.test(m)) {
    return 'COMPLAINT_SUPPORT';
  }
  if (/(nid|national\s*id|document|upload|duplicate|ন্যাশনাল|জাতীয়\s*পরিচয়পত্র|ডকুমেন্ট|কাগজ|আপলোড|ডুপ্লিকেট|kagoj)/i.test(m)) {
    return 'DOCUMENTS_REG';
  }
  if (/(account|savings|current|open|register|registration|অ্যাকাউন্ট|সেভিংস|কারেন্ট|খুল|খোলা|রেজিস্ট্রেশন|khola|kholar|khulbo)/i.test(m)) {
    return 'ACCOUNT_OPEN';
  }
  if (/(inflation|মুদ্রাস্ফীতি|মূল্যস্ফীতি|cib|dbr)/i.test(m)) {
    return 'CONCEPT';
  }
  return 'GENERAL';
}

function generateContextualBankingReply(msg, user = {}, langMode = 'bn', pattern = null) {
  const safeMsg = String(msg || '');
  const m = safeMsg.toLowerCase();
  const safeUser = user && typeof user === 'object' ? user : { full_name: 'Customer', role: 'GUEST' };
  const userName = safeUser.full_name && safeUser.full_name !== 'Guest Customer'
    ? safeUser.full_name.split(' ')[0]
    : null;
  const resolvedPattern = pattern || classifyQuestionPattern(safeMsg);
  const topic = detectTopic(m);

  const pick = (bnText, enText, banglishText = null) => {
    if (langMode === 'banglish' && banglishText) return banglishText;
    return langMode === 'en' ? enText : (banglishText && langMode === 'banglish' ? banglishText : bnText);
  };

  if (resolvedPattern === 'GREETING') {
    return pick(
      `হ্যালো${userName ? ` ${userName}` : ''}! Smart Banking PLC এআই সহকারী। ব্যালেন্স/KYC, ট্রান্সফার ও ইন্টার-ব্যাংক ফি, ডিপোজিট, চেক উত্তোলন, কার্ড/চেকবই বা লোন বিষয়ে সরাসরি আপনার প্রশ্ন লিখুন।`,
      `Hello${userName ? ` ${userName}` : ''}! I am the Smart Banking PLC AI Assistant. Ask any specific question about your balance/KYC, transfers & inter-bank fees, deposits, cheque withdrawals, cards, cheque books, or loans.`,
      `Hello${userName ? ` ${userName}` : ''}! Ami Smart Banking PLC AI Assistant. Balance/KYC, transfer o inter-bank fee, deposit, cheque withdrawal, card, cheque book ba loan niye apnar proshno likhun.`
    );
  }

  if (resolvedPattern === 'TRANSACTION_EXECUTION') {
    return pick(
      `নিরাপত্তার কারণে চ্যাট উইন্ডো থেকে সরাসরি টাকা পাঠানো, উত্তোলন বা ব্যালেন্স পরিবর্তন করা যায় না।\n\nনিজে নিরাপদভাবে সম্পন্ন করতে পোর্টালের **ফান্ড ট্রান্সফার (Fund Transfer)**, **টাকা জমা (Deposit Money)** অথবা **নগদ উত্তোলন (Withdraw Money)** মেনু ব্যবহার করুন।`,
      `For security and regulatory safety, funds cannot be transferred, withdrawn, or modified directly inside this chat.\n\nPlease use the portal's **Fund Transfer**, **Deposit Money**, or **Withdraw Money** menus to execute transactions safely.`,
      `Security-r karone chat theke sorasori taka pathano, withdraw ba balance change kora jay na.\n\nNije safely korte portal-er **Fund Transfer**, **Deposit Money**, ba **Withdraw Money** menu use korun.`
    );
  }

  if (resolvedPattern === 'PERSONAL_STATUS') {
    if (!safeUser || safeUser.role === 'GUEST' || !safeUser.customer_id) {
      if (safeUser?.role === 'ADMIN') {
        return pick(
          `আপনি বর্তমানে **${safeUser.full_name}** (অ্যাডমিন / ${safeUser.department || 'Operations'}) হিসেবে লগইন আছেন। গ্রাহকদের হিসাব দেখতে **Customer Directory** ব্যবহার করুন।`,
          `You are logged in as Officer **${safeUser.full_name}** (${safeUser.department || 'Operations'}). Open **Customer Directory** to inspect customer accounts.`
        );
      }
      return pick(
        `ব্যক্তিগত ব্যালেন্স, KYC বা অ্যাকাউন্ট স্ট্যাটাস দেখতে অনুগ্রহ করে আগে **/login.html** থেকে আপনার অ্যাকাউন্টে লগইন করুন।`,
        `Please log in at **/login.html** first to check your live balance, KYC status, or account status.`,
        `Apnar balance, KYC ba account status dekhte age **/login.html** theke login korun.`
      );
    }

    const bal = Number(safeUser.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return pick(
      `**আপনার বর্তমান অ্যাকাউন্ট তথ্য (${safeUser.account_number || 'Pending'}):**\n- **ব্যালেন্স:** ৳${bal}\n- **KYC স্ট্যাটাস:** ${safeUser.kyc_status || 'Pending'}${safeUser.kyc_rejection_reason ? ` (কারণ: ${safeUser.kyc_rejection_reason})` : ''}\n- **অ্যাকাউন্ট অবস্থা:** ${safeUser.account_operational_status || 'Restricted'} (${safeUser.account_type || 'Savings'})\n- **ডেবিট কার্ড:** ${safeUser.card_status || 'Not Issued'} | **অবশিষ্ট চেক পাতা:** ${safeUser.cheque_book_leaves_remaining ?? 0}`,
      `**Your Live Account Summary (${safeUser.account_number || 'Pending'}):**\n- **Balance:** BDT ${bal}\n- **KYC Status:** ${safeUser.kyc_status || 'Pending'}${safeUser.kyc_rejection_reason ? ` (Reason: ${safeUser.kyc_rejection_reason})` : ''}\n- **Account Status:** ${safeUser.account_operational_status || 'Restricted'} (${safeUser.account_type || 'Savings'})\n- **Debit Card:** ${safeUser.card_status || 'Not Issued'} | **Cheque Leaves Remaining:** ${safeUser.cheque_book_leaves_remaining ?? 0}`,
      `**Apnar Account Summary (${safeUser.account_number || 'Pending'}):**\n- **Balance:** BDT ${bal}\n- **KYC Status:** ${safeUser.kyc_status || 'Pending'}${safeUser.kyc_rejection_reason ? ` (Karon: ${safeUser.kyc_rejection_reason})` : ''}\n- **Account Status:** ${safeUser.account_operational_status || 'Restricted'} (${safeUser.account_type || 'Savings'})\n- **Debit Card:** ${safeUser.card_status || 'Not Issued'} | **Cheque Leaves:** ${safeUser.cheque_book_leaves_remaining ?? 0}`
    );
  }

  if (resolvedPattern === 'TROUBLESHOOT_WHY') {
    if (topic === 'TRANSFER' || topic === 'INTERBANK') {
      if (safeUser?.customer_id && safeUser.kyc_status !== 'Approved') {
        return pick(
          `আপনার ট্রান্সফার আটকে থাকার প্রধান কারণ: আপনার KYC স্ট্যাটাস বর্তমানে **${safeUser.kyc_status}**।\n১. **KYC Verification** পেজে গিয়ে ডকুমেন্ট যাচাই/রি-আপলোড করুন।\n২. অফিসার KYC অনুমোদন (**Approved**) করলে সাথে সাথে ট্রান্সফার চালু হবে।`,
          `Your transfer is currently blocked because your KYC status is **${safeUser.kyc_status}** (transfers require **Approved** KYC).\n1. Open **KYC Verification** to submit or re-upload required documents.\n2. Once an officer sets KYC to **Approved**, outgoing transfers unlock immediately.`,
          `Apnar transfer bondho thakar karon holo apnar KYC status ekhon **${safeUser.kyc_status}** (transfer korte **Approved** KYC lagbe).\n1. **KYC Verification** page theke documents submit/re-upload korun.\n2. Admin KYC **Approved** korle sathe sathe transfer chalu hobe.`
        );
      }
      if (safeUser?.customer_id && ['Closed', 'Suspended'].includes(safeUser.account_operational_status)) {
        return pick(
          `আপনার অ্যাকাউন্টের অবস্থা বর্তমানে **${safeUser.account_operational_status}** হওয়ায় ট্রান্সফার বন্ধ রয়েছে। **Account Closure** পেজ থেকে Reopen অথবা ব্রাঞ্চে যোগাযোগ করুন।`,
          `Outgoing transfers are blocked because your account status is **${safeUser.account_operational_status}**. Use **Reopen Account** or contact support to reactivate.`
        );
      }
      return pick(
        `ট্রান্সফার ব্যর্থ হওয়ার সাধারণ কারণসমূহ:\n1. **KYC Approved নয়** (সব আউটগোয়িং ট্রান্সফারে Approved KYC আবশ্যক)।\n2. **অপর্যাপ্ত ব্যালেন্স** (ইন্টার-ব্যাংক **NPSB ৳১০ / RTGS ৳১০০** ফিসহ ব্যালেন্স থাকতে হবে)।\n3. ভুল অ্যাকাউন্ট নম্বর বা অ্যাকাউন্ট **Closed/Suspended**।`,
        `Common reasons a transfer fails:\n1. **KYC is not Approved** (mandatory for all outgoing transfers).\n2. **Insufficient balance** (must cover transfer amount + clearing fee: NPSB BDT 10 / RTGS BDT 100).\n3. Invalid target account number or account status is **Closed/Suspended**.`,
        `Transfer fail howar karon:\n1. **KYC Approved na thaka** (outgoing transfer-e Approved KYC lagbe).\n2. **Balance kom thaka** (inter-bank **NPSB 10 / RTGS 100 BDT** fee soho balance lagbe).\n3. Bhul account number ba account **Closed/Suspended** thaka.`
      );
    }

    if (topic === 'AUTH_OTP') {
      return pick(
        `লগইন বা **OTP সমস্যা** সমাধানের ধাপ:\n1. ইনবক্সের সাথে **Spam/Junk** ফোল্ডার চেক করুন (OTP মেয়াদ ১০ মিনিট, সর্বোচ্চ ৫ বার ভুল চেষ্টা করা যায়)।\n2. অ্যাডমিন লগইন অবশ্যই **/admin-login.html** দিয়ে করবেন (**/login.html** শুধু কাস্টমারদের জন্য)।\n3. ৫ বার ভুল করলে পুনরায় **Resend OTP** / লগইন শুরু করুন।`,
        `How to fix **Login / OTP issues**:\n1. Check your Email Inbox and **Spam/Junk** folder (OTPs expire in 10 minutes, max 5 attempts).\n2. Officers/Admins must sign in via **/admin-login.html** (**/login.html** is for customers only).\n3. If locked after 5 wrong tries or expired, request a fresh OTP by logging in again.`
      );
    }

    if (topic === 'DOCUMENTS_REG' || topic === 'ACCOUNT_OPEN') {
      return pick(
        `রেজিস্ট্রেশন বা ডকুমেন্ট এররের সম্ভাব্য কারণ:\n1. **ইমেইল, মোবাইল বা NID ডুপ্লিকেট:** একটি NID/ইমেইল/ফোন দিয়ে একবারই অ্যাকাউন্ট খোলা যায়, এবং ৩টি তথ্য অবশ্যই ভিন্ন হতে হবে।\n2. **ফাইল সাইজ/ফরম্যাট:** শুধু JPG/PNG/PDF অনুমোদিত (সর্বোচ্চ ৫MB)।`,
        `Common registration or document upload errors:\n1. **Duplicate Email/Phone/NID:** Each must be unique across accounts and distinct from each other.\n2. **File constraints:** Only JPG, PNG, or PDF up to 5MB (10MB for bank statements) are accepted.`
      );
    }

    if (topic === 'CARD_BLOCK_ACTIVATE' || topic === 'CARD_SERVICE') {
      return pick(
        `কার্ড অ্যাক্টিভ না হওয়ার কারণ:\n- কার্ড **Inactive** অবস্থায় থাকলে (ডেলিভারির পর) **Dashboard / Profile** থেকে নিজে **Activate Card** করতে পারবেন।\n- কার্ড একবার **Blocked** হলে নিরাপত্তার কারণে নিজে অ্যাক্টিভ করা যায় না — **"New Service Request" > "Blocked Card Activation Request"** সাবমিট করে কমেন্ট বক্সে কারণ লিখুন।`,
        `Why your card won't activate:\n- Only **Inactive** delivered cards can be self-activated from **Dashboard / Profile**.\n- If your card is **Blocked**, self-activation is disabled for security — submit **"New Service Request" > "Blocked Card Activation Request"** with the reason in comments for Officer approval.`
      );
    }
  }

  if (resolvedPattern === 'COMPARISON') {
    if (topic === 'INTERBANK' || /(npsb|beftn|rtgs)/i.test(m)) {
      return pick(
        `| চ্যানেল | ফি | ব্যবহার |\n|---|---|---|\n| **BEFTN** | **ফ্রি (৳০)** | সাধারণ ইন্টার-ব্যাংক ট্রান্সফার (কোনো চার্জ নেই) |\n| **NPSB** | **৳১০** | তাৎক্ষণিক ইন্টার-ব্যাংক কার্ড/অ্যাকাউন্ট ফান্ড ট্রান্সফার |\n| **RTGS** | **৳১০০** | বড় অঙ্কের রিয়েল-টাইম সেটেলমেন্ট |\n\n*একই ব্যাংক (Smart Banking -> Smart Banking) ট্রান্সফার সবসময় সম্পূর্ণ ফ্রি (৳০)।*`,
        `| Channel | Fee | Best For |\n|---|---|---|\n| **BEFTN** | **Free (BDT 0)** | Standard inter-bank transfers with zero charge |\n| **NPSB** | **BDT 10** | Instant retail inter-bank fund transfers |\n| **RTGS** | **BDT 100** | High-value real-time gross settlement |\n\n*Same-bank Smart Banking P2P transfers are always Free (BDT 0).*`
      );
    }
    if (topic === 'DPS_FDR') {
      return pick(
        `- **ডিপিএস (DPS):** প্রতি মাসে নির্দিষ্ট কিস্তি (সর্বনিম্ন ৳৫০০, মেয়াদ ১–১০ বছর) জমা দিয়ে দীর্ঘমেয়াদী সঞ্চয়।\n- **এফডিআর (FDR):** এককালীন টাকা জমা (সর্বনিম্ন ৳১০,০০০, মেয়াদ ১ মাস–১+ বছর); বিপরীতে ৯০% পর্যন্ত লোন নেওয়া যায়।`,
        `- **DPS:** Monthly recurring installment savings (from BDT 500/mo, 1-10 year tenor).\n- **FDR:** Lump-sum fixed deposit (minimum BDT 10,000, 1 month+ tenor) with up to 90% loan-against-FDR facility.`
      );
    }
    if (topic === 'LOAN') {
      return pick(
        `| স্কিম | সর্বোচ্চ সীমা | জামানত |\n|---|---|---|\n| **স্মার্ট সহজ** | ৳১ কোটি | জামানতবিহীন (৩–৫ বছর ব্যবসা) |\n| **স্মার্ট সম্ভাবনা** | ৳১০ লাখ–৳১ কোটি | ৩০–৫০% FDR লিয়েন |\n| **স্মার্ট সম্পদ** | ৳৫ কোটি | মেশিনারি/সম্পত্তি (LTV ৬০–৮০%) |\n| **আঁচল ঋণ** | ৳৫০ লাখ | জামানতবিহীন (নারী উদ্যোক্তা) |`,
        `| Scheme | Max Limit | Collateral |\n|---|---|---|\n| **Smart Shahaj** | BDT 1 Cr | Unsecured (3-5 yrs business) |\n| **Smart Shombhabona** | BDT 10 Lac-1 Cr | 30-50% FDR collateral |\n| **Smart Sampad** | BDT 5 Cr | Asset/Machinery (LTV 60-80%) |\n| **Anchol Rin** | BDT 50 Lac | Unsecured (Women Entrepreneurs) |`
      );
    }
  }

  if (resolvedPattern === 'DIRECT_FEE_LIMIT_FACT') {
    switch (topic) {
      case 'INTERBANK':
        return pick(
          `ইন্টার-ব্যাংক ট্রান্সফার ফি চ্যানেল অনুযায়ী:\n- **BEFTN:** সম্পূর্ণ ফ্রি (**৳০**)\n- **NPSB:** **৳১০**\n- **RTGS:** **৳১০০**\nএকই ব্যাংকের মধ্যে ট্রান্সফার সম্পূর্ণ **ফ্রি (৳০)**।`,
          `Inter-bank transfer fees by clearing channel:\n- **BEFTN:** **BDT 0 (Free)**\n- **NPSB:** **BDT 10**\n- **RTGS:** **BDT 100**\nSame-bank P2P transfers inside Smart Banking PLC are **Free (BDT 0)**.`,
          `Inter-bank transfer fee:\n- **BEFTN:** **Free (0 BDT)**\n- **NPSB:** **10 BDT**\n- **RTGS:** **100 BDT**\nSmart Banking-er nijossho P2P transfer sompurno **Free (0 BDT)**.`
        );
      case 'TRANSFER':
        return pick(
          `Smart Banking PLC-এর মধ্যে P2P ফান্ড ট্রান্সফার সম্পূর্ণ **ফ্রি (৳০)**। পার্টনার ব্যাংকে পাঠালে **BEFTN ফ্রি (৳০)**, **NPSB ৳১০**, ও **RTGS ৳১০০** (সর্বোচ্চ সীমা ৳১,০০,০০,০০০)।`,
          `Same-bank Smart Banking P2P transfers are **Free (BDT 0)**. Inter-bank transfers cost **BDT 0 (BEFTN)**, **BDT 10 (NPSB)**, or **BDT 100 (RTGS)** up to BDT 10,000,000.`
        );
      case 'CHEQUE_BOOK':
        return pick(
          `নতুন KYC-অনুমোদিত অ্যাকাউন্টের **১০ পাতার স্টার্টার চেকবই ফ্রি**। অতিরিক্ত চেকবইয়ের ফি **৳৩৪৫** (৩০০ টাকা + ১৫% ভ্যাট), অথবা কার্ড রিপ্লেসমেন্টসহ বান্ডেল নিলে **৳৬৯০**।`,
          `The initial **10-leaf starter Cheque Book is FREE** upon KYC approval. Each additional Cheque Book costs **BDT 345** (300 + 15% VAT), or **BDT 690** bundled with Card Replacement.`,
          `Notun account-er **10 patar starter Cheque Book FREE**. Extra Cheque Book-er fee **345 BDT** (VAT soho), ar Card Replacement soho bundle nile **690 BDT**.`
        );
      case 'CARD_SERVICE':
      case 'CARD_BLOCK_ACTIVATE':
        return pick(
          `প্রথম ডেবিট কার্ড (৫ বছর মেয়াদী) **বিনামূল্যে** দেওয়া হয়। হারানো/রি-ইস্যু ফি **৳৩৪৫** (কার্ড নম্বর এক রেখে শুধু CVC পরিবর্তন হয়), **বার্ষিক চার্জ ৳৬৯০/বছর** (অ্যাকাউন্টে ৳৬৯০ না থাকলে বাকি সব ঠিক থাকবে, শুধু জমা হওয়া পর্যন্ত কার্ডে কেনাকাটা বন্ধ থাকবে), আর ৫ বছর পর **Renewal**-এ কার্ড নম্বর ও CVC দুটোই একই থাকে।`,
          `Your initial Debit Card (5-year validity) is **FREE**. Card Re-issue costs **BDT 345** (keeps same card number, updates ONLY CVC), **Yearly charge is BDT 690/year** (if balance < 690, account stays normal while card purchases are held until BDT 690 is deposited), and **5-Year Renewal** keeps both the same Card Number AND same CVC.`,
          `Prothom Debit Card (5 bosor meyadi) **FREE**. Re-issue fee **345 BDT** (Card number same thake, sudhu CVC change hoy), **Yearly charge 690 BDT** (account-e 690 na thakle baki sob thik thakbe, sudhu 690 deposit na howa porjonto card diye kenakata kora jabe na), ar 5 bosor por **Renewal**-e card number ar CVC dutoi same thake.`
        );
      case 'CLOSURE':
        return pick(
          `অ্যাকাউন্ট ক্লোজিং ফি: **সেভিংস ৳২০০** ও **কারেন্ট ৳৩০০** (+১৫% ভ্যাট প্রযোজ্য)। DPS/FDR-এর কোনো ক্লোজিং ফি নেই।`,
          `Account closure fees: **Savings BDT 200**, **Current BDT 300** (+ 15% VAT). DPS/FDR closures have **BDT 0** fee.`,
          `Account closing fee: **Savings 200 BDT**, **Current 300 BDT** (+15% VAT). DPS/FDR-e kono closing fee nai.`
        );
      case 'ACCOUNT_OPEN':
        return pick(
          `Smart Savings অ্যাকাউন্টের ন্যূনতম প্রাথমিক জমা **৳৫০০** এবং অনুমোদন সময় সাধারণত ২ কর্মদিবস।`,
          `Minimum initial deposit for a Smart Savings Account is **BDT 500** (typical approval time: 2 business days).`,
          `Smart Savings account khulte minimum deposit **500 BDT**, ar approval time sadharonoto 2 kormodibos.`
        );
      case 'DPS_FDR':
        return pick(
          `ডিপিএস শুরু হয় মাসিক **৳৫০০** থেকে (মেয়াদ ১–১০ বছর) এবং এফডিআর শুরু হয় ন্যূনতম **৳১০,০০০** থেকে।`,
          `DPS starts from **BDT 500/month** (1-10 years), and FDR starts at **BDT 10,000** minimum deposit.`
        );
      case 'LOAN':
        return pick(
          `লোন সীমা: **স্মার্ট সহজ** ৳১ কোটি, **সম্ভাবনা** ৳১ কোটি, **সম্পদ** ৳৫ কোটি, **ইমারত** ৳১০ কোটি এবং **আঁচল ঋণ** (নারী উদ্যোক্তা) ৳৫০ লাখ। পার্সোনাল লোনের বয়সসীমা ২২–৬৫ বছর।`,
          `Loan limits: **Smart Shahaj** up to BDT 1 Cr, **Shombhabona** up to 1 Cr, **Sampad** up to 5 Cr, **Emarat** up to 10 Cr, and **Anchol Rin** up to 50 Lac (Women Entrepreneurs). Retail loan eligibility age: 22-65 yrs.`
        );
      case 'COMPLAINT_SUPPORT':
        return pick(
          `২৪/৭ হেল্পলাইন: **16218** (বিদেশ থেকে **+88 09610016218**), ইমেইল: **contactcenter@smartbank.com.bd**। অভিযোগ সমাধানের সময়সীমা ২৪–৪৮ ঘণ্টা।`,
          `24/7 Contact Center: **16218** (abroad: **+88 09610016218**), email: **contactcenter@smartbank.com.bd**. Complaint resolution SLA: 24-48 hours.`
        );
    }
  }

  if (resolvedPattern === 'YES_NO_RULE') {
    if (topic === 'TRANSFER' || topic === 'INTERBANK' || topic === 'KYC') {
      if (/(kyc|কেওয়াইসি|chara|ছাড়া|without|pending|পেন্ডিং)/i.test(m)) {
        return pick(
          `**না**, KYC **Approved** হওয়া ছাড়া আউটগোয়িং ফান্ড ট্রান্সফার বা ইন্টার-ব্যাংক ট্রান্সফার করা যাবে না। প্রথমে **KYC Verification** পেজ থেকে যাচাই সম্পন্ন করুন।`,
          `**No**, outgoing fund transfers (same-bank or inter-bank) strictly require an **Approved** KYC status. Complete your **KYC Verification** first.`,
          `**Na**, KYC **Approved** na hole Fund Transfer ba Inter-Bank transfer kora jabe na. Age **KYC Verification** complete korun.`
        );
      }
      return pick(
        `**হ্যাঁ**, আপনার KYC **Approved** এবং অ্যাকাউন্ট **Active** থাকলে Smart Banking ও পার্টনার ব্যাংকে রিয়েল-টাইমে টাকা পাঠাতে পারবেন (একই ব্যাংক ও BEFTN ফ্রি)।`,
        `**Yes**, as long as your KYC is **Approved** and account is **Active**, you can transfer funds to Smart Banking accounts (Free) or Partner Banks via NPSB/BEFTN/RTGS.`
      );
    }
    if (topic === 'CARD_BLOCK_ACTIVATE') {
      return pick(
        `**না**, নিরাপত্তার কারণে গ্রাহক নিজে **Blocked** কার্ড অ্যাক্টিভ করতে পারবেন না। তবে নতুন ডেলিভার হওয়া **Inactive** কার্ড নিজে থেকেই ড্যাশবোর্ডে **Activate Card** দিয়ে চালু করা যায়। ব্লক কার্ড চালু করতে **"Blocked Card Activation Request"** সাবমিট করুন।`,
        `**No**, once a Debit Card is **Blocked**, you cannot self-activate it for security reasons (unlike newly delivered **Inactive** cards). Submit a **"Blocked Card Activation Request"** in New Service Request with your reason so an officer can reactivate it.`
      );
    }
    if (topic === 'DOCUMENTS_REG' || topic === 'ACCOUNT_OPEN') {
      return pick(
        `**না**, একই NID, ইমেইল বা মোবাইল নম্বর দিয়ে একাধিক অ্যাকাউন্ট খোলা যাবে না; এবং নিবন্ধনের সময় ইমেইল, ফোন ও NID অবশ্যই ভিন্ন হতে হবে।`,
        `**No**, duplicate National ID (NID), Email, or Phone numbers are strictly not permitted across multiple accounts, and all three fields must be distinct.`
      );
    }
    if (topic === 'CLOSURE') {
      return pick(
        `**হ্যাঁ**, অ্যাকাউন্ট বন্ধ করার পরও আপনার পুরনো Customer ID দিয়ে **Account Closure** পেজের **"Reopen Account"** অপশনের মাধ্যমে পুনরায় অ্যাকাউন্ট চালু করা যায়।`,
        `**Yes**, after an account is closed, you can reopen an account under your existing Customer ID using the **"Reopen Account"** option on the Account Closure page.`
      );
    }
  }

  if (resolvedPattern === 'DOCUMENT_CHECKLIST') {
    if (topic === 'LOAN') {
      return pick(
        `**লোন আবেদনের প্রয়োজনীয় ডকুমেন্টস:**\n1. আবেদনকারীর NID / পাসপোর্ট ও ছবি\n2. পার্সোনাল গ্যারান্টরের NID ও ছবি\n3. সর্বশেষ ৬ মাসের ব্যাংক স্টেটমেন্ট (সর্বোচ্চ ১০MB)\n4. আয়ের প্রমাণ (Salary Certificate / Pay Slip / Trade License)\n5. সর্বশেষ ইউটিলিটি বিল ও প্রযোজ্য ক্ষেত্রে e-TIN`,
        `**Required Documents for Loan Inquiry:**\n1. Applicant NID / Passport & recent photo\n2. Personal Guarantor NID & photo\n3. Last 6 months' Bank Statement (max 10MB)\n4. Proof of Income (Salary Certificate / Pay Slip / Trade License)\n5. Latest Utility Bill & e-TIN (if applicable)`
      );
    }
    if (topic === 'CLOSURE') {
      return pick(
        `**অ্যাকাউন্ট বন্ধ করতে যা যা লাগবে:**\n1. অ্যাকাউন্ট হোল্ডারের NID কপি\n2. স্বাক্ষরিত ক্লোজার আবেদন (পোর্টাল ফর্ম)\n3. অব্যবহৃত চেকবই ও ডেবিট কার্ড জমা দেওয়া\n4. বকেয়া দেনা সমন্বয় ও সেটেলমেন্ট তথ্য`,
        `**Checklist for Account Closure:**\n1. Account Holder NID copy\n2. Signed Closure Request submission in portal\n3. Surrender unused Cheque Leaves & Debit Card\n4. Settlement preference & clearance of any dues`
      );
    }
    return pick(
      `**অ্যাকাউন্ট খোলা / KYC যাচাইয়ের প্রয়োজনীয় ডকুমেন্টস:**\n1. আবেদনকারীর NID / পাসপোর্ট ও ২ কপি ছবি\n2. নমিনির NID ও ১ কপি ছবি\n3. বর্তমান ঠিকানার ইউটিলিটি বিল (সর্বোচ্চ ৩ মাসের)\n4. আয়ের প্রমাণ (Job ID / Salary Slip / Trade License)\n*ফরম্যাট: JPG, PNG বা PDF (সর্বোচ্চ ৫MB)।*`,
      `**Required Documents (Account Opening / KYC):**\n1. Applicant NID / Passport & 2 passport photos\n2. Nominee NID & 1 photo\n3. Recent Utility Bill (not older than 3 months)\n4. Proof of Income (Salary Slip / Job ID / Trade License)\n*Accepted formats: JPG, PNG, PDF up to 5MB each.*`,
      `**Account Open / KYC er jonno ja ja kagoj lagbe:**\n1. Applicant-er NID / Passport o 2 copy chobi\n2. Nominee-r NID o 1 copy chobi\n3. Current address-er Utility Bill (last 3 months)\n4. Income Proof (Job ID / Salary Slip / Trade License)\n*Format: JPG, PNG ba PDF (max 5MB).*`
    );
  }

  switch (topic) {
    case 'INTERBANK':
      return pick(
        `**অন্য ব্যাংকে (Inter-Bank) টাকা পাঠানোর নিয়ম:**\n1. পোর্টালের **Fund Transfer** পেজে গিয়ে **Inter-Bank Transfer** ট্যাব খুলুন (প্রথমে KYC **Approved** থাকতে হবে)।\n2. গন্তব্য ব্যাংক (Sonali / DBBL / BRAC / Islami / City Bank), অ্যাকাউন্ট নম্বর ও চ্যানেল নির্বাচন করুন (**BEFTN: ফ্রি**, **NPSB: ৳১০**, **RTGS: ৳১০০**)।\n3. পরিমাণ ও রেফারেন্স দিয়ে কনফার্ম করুন।\n\n*অন্য ব্যাংক থেকে Smart Banking-এ টাকা আনতে চাইলে **/other-bank-portal.html** (Partner Bank Demo Portal) ব্যবহার করুন।*`,
        `**How to Transfer to Another Bank (Inter-Bank):**\n1. Open **Fund Transfer > Inter-Bank Transfer** (requires **Approved** KYC).\n2. Select Target Bank (Sonali / DBBL / BRAC / Islami / City Bank), Account Number, and Channel (**BEFTN: Free**, **NPSB: BDT 10**, **RTGS: BDT 100**).\n3. Enter amount & reference and submit.\n\n*To send money FROM a Partner Bank INTO Smart Banking PLC, use **/other-bank-portal.html**.*`,
        `**Onno Bank-e (Inter-Bank) Taka Pathanor Niyom:**\n1. **Fund Transfer > Inter-Bank Transfer** tab open korun (age KYC **Approved** hote hobe).\n2. Target Bank (Sonali / DBBL / BRAC / Islami / City Bank), Account No o Channel select korun (**BEFTN: Free**, **NPSB: 10 BDT**, **RTGS: 100 BDT**).\n3. Amount o reference diye confirm korun.\n\n*Onno bank theke Smart Banking-e taka ante **/other-bank-portal.html** use korun.*`
      );

    case 'TRANSFER':
      return pick(
        `**ফান্ড ট্রান্সফার (Fund Transfer) করার ধাপ:**\n1. পোর্টালে লগইন করে বাম মেনু থেকে **Fund Transfer** অপশনে যান (আপনার KYC অবশ্যই **Approved** থাকতে হবে)।\n2. একই ব্যাংকে পাঠাতে প্রাপকের Smart Banking অ্যাকাউন্ট নম্বর ও পরিমাণ দিন (**ফি ৳০**, তাৎক্ষণিক ট্রান্সফার)।\n3. অন্য ব্যাংকে পাঠাতে **Inter-Bank Transfer** ট্যাব ব্যবহার করুন (BEFTN ফ্রি / NPSB ৳১০ / RTGS ৳১০০)।`,
        `**How to Make a Fund Transfer:**\n1. Open **Fund Transfer** from your Customer Portal sidebar (your KYC must be **Approved**).\n2. Enter the recipient's Smart Banking account number and amount for an instant **Free (BDT 0)** P2P transfer.\n3. Switch to the **Inter-Bank Transfer** tab to send to Partner Banks (BEFTN Free / NPSB BDT 10 / RTGS BDT 100).`,
        `**Fund Transfer Korar Niyom:**\n1. Sidebar theke **Fund Transfer** page-e jan (KYC **Approved** thakte hobe).\n2. Same-bank Smart Banking account-e pathate receiver A/C no o amount din (**Free / 0 BDT**).\n3. Onno bank-e pathate **Inter-Bank Transfer** tab select korun (BEFTN Free / NPSB 10 / RTGS 100 BDT).`
      );

    case 'DEPOSIT':
      return pick(
        `**অ্যাকাউন্টে টাকা জমা (Deposit) করার নিয়ম:**\n1. গ্রাহক পোর্টালের **Deposit Money** পেজে যান।\n2. জমার পরিমাণ, প্রেরকের নাম, মোবাইল, মেথড ও ট্রানজ্যাকশন আইডি লিখুন।\n3. ডিপোজিট স্লিপ/রিসিটের ছবি আপলোড করে সাবমিট করুন।\n4. ব্যাংক অফিসার স্লিপ যাচাই ও অনুমোদন করলে ব্যালেন্স সাথে সাথে যুক্ত হবে।`,
        `**How to Deposit Money:**\n1. Open **Deposit Money** in your Customer Portal.\n2. Enter deposit amount, sender name/mobile, method, and transaction reference.\n3. Upload a clear photo of your deposit slip/receipt and submit.\n4. An officer verifies the slip and credits your balance upon approval.`,
        `**Taka Joma (Deposit) Korar Niyom:**\n1. Customer Portal-er **Deposit Money** page-e jan.\n2. Amount, sender name/mobile, method o transaction ID likhun.\n3. Deposit slip/receipt-er chobi upload kore submit korun.\n4. Bank officer verify korlei apnar balance add hobe.`
      );

    case 'WITHDRAWAL':
      return pick(
        `**চেকের মাধ্যমে নগদ টাকা উত্তোলন (Cash Withdrawal) করার নিয়ম:**\n1. পোর্টালের **Withdraw Money** পেজে যান (ব্যালেন্স পর্যাপ্ত থাকতে হবে এবং অ্যাকাউন্ট Active থাকতে হবে)।\n2. ব্যবহৃত নয় এমন **চেক নম্বর**, তারিখ, প্রাপকের নাম (Payee) ও পরিমাণ লিখুন।\n3. স্বাক্ষরিত চেকের পাতার ছবি আপলোড করে আবেদন জমা দিন।\n4. অফিসার অনুমোদন করলে **Cash Paid** হবে এবং আপনি অফিশিয়াল রসিদ প্রিন্ট করতে পারবেন।`,
        `**How to Withdraw Cash via Cheque:**\n1. Open **Withdraw Money** in your Customer Portal (requires Active status and sufficient balance).\n2. Enter an unused **Cheque Number**, cheque date, payee name, and amount.\n3. Upload a clear photo of the cheque leaf and submit.\n4. Once processed (**Cash Paid**), download/print your official receipt from Withdrawal History.`,
        `**Cheque Diye Taka Tolar (Withdraw) Niyom:**\n1. **Withdraw Money** page-e jan (Account Active o porjapto balance thakte hobe).\n2. Notun **Cheque Number**, date, Payee name o amount din.\n3. Cheque leaf-er photo upload kore submit korun.\n4. Officer approve korle **Cash Paid** hobe ebong receipt print korte parben.`
      );

    case 'KYC':
      return pick(
        `**KYC যাচাই ও স্ট্যাটাস নিয়ম:**\n1. রেজিস্ট্রেশনের পর অ্যাডমিন আপনার NID, ছবি ও ঠিকানা যাচাই করেন।\n2. যদি KYC **Rejected** বা পুনরায় ডকুমেন্ট চাওয়া হয়, তবে **KYC Verification** পেজ থেকে নতুন ডকুমেন্ট আপলোড করুন।\n3. ফান্ড ট্রান্সফার ও পূর্ণ ব্যাংকিং সেবার জন্য KYC **Approved** থাকা বাধ্যতামূলক।`,
        `**KYC Verification Guide:**\n1. After registration, Bank Officers review your submitted NID, photo, and address proof.\n2. If rejected or correction is requested, re-upload documents on the **KYC Verification** page.\n3. **Approved** KYC is required to unlock outgoing transfers and full card/cheque features.`
      );

    case 'AUTH_OTP':
      return pick(
        `**লগইন, ২-স্টেপ OTP এবং পাসওয়ার্ড রিসেট:**\n- **গ্রাহক লগইন:** **/login.html** ব্যবহার করুন।\n- **ব্যাংক অফিসার লগইন:** **/admin-login.html** (ইমেইলে ৬-ডিজিট 2FA OTP যায়, মেয়াদ ১০ মিনিট, সর্বোচ্চ ৫ বার ভুল চেষ্টা)।\n- **পাসওয়ার্ড ভুলে গেলে:** লগইন পেজের **"Forgot Password"** থেকে ইমেইল OTP দিয়ে রিসেট করতে পারবেন।`,
        `**Login, 2FA OTP & Password Reset:**\n- **Customers:** Sign in via **/login.html**.\n- **Bank Officers:** Sign in via **/admin-login.html** with 6-digit Email 2FA OTP (10-min expiry, max 5 attempts).\n- **Forgot Password:** Click **"Forgot Password"** on the login page to reset via Email OTP.`
      );

    case 'CLOSURE':
      return pick(
        `**অ্যাকাউন্ট বন্ধ (Closure) ও পুনরায় চালু করার নিয়ম:**\n1. **Account Closure** পেজ থেকে কারণ ও ব্যালেন্স সেটেলমেন্ট মাধ্যম উল্লেখ করে আবেদন করুন।\n2. অব্যবহৃত চেকবই ও ডেবিট কার্ড জমা দিন। ফি: সেভিংস ৳২০০, কারেন্ট ৳৩০০ (+১৫% ভ্যাট)।\n3. পরবর্তীতে অ্যাকাউন্ট আবার চালু করতে চাইলে একই পেজের **"Reopen Account"** বাটন ব্যবহার করুন।`,
        `**Account Closure & Reopening:**\n1. Open **Account Closure**, enter reason and settlement choice, and submit.\n2. Surrender unused cheque leaves & debit card. Fee: Savings BDT 200, Current BDT 300 (+15% VAT).\n3. To reopen later under your Customer ID, use **"Reopen Account"** on the same page.`
      );

    case 'CARD_BLOCK_ACTIVATE':
      return pick(
        `**ডেবিট কার্ড ব্লক ও পুনরায় অ্যাক্টিভ:**\n1. কার্ড হারালে বা চুরি হলে সাথে সাথে **Dashboard / Profile** থেকে **Block Card** ক্লিক করুন (অথবা কল করুন **16218**)।\n2. **Blocked** কার্ড নিজে অ্যাক্টিভ করা যায় না — **"New Service Request" > "Blocked Card Activation Request"** দিয়ে কারণ লিখুন।\n3. নতুন কার্ড নিতে **"Card Replacement Request"** করুন (ফি ৳৩৪৫)।`,
        `**Debit Card Block & Reactivation:**\n1. Click **Block Card** immediately in **Dashboard / Profile** (or call **16218**).\n2. Blocked cards require officer review — submit **"New Service Request" > "Blocked Card Activation Request"** with reason.\n3. For a new card number, submit **"Card Replacement Request"** (fee BDT 345).`
      );

    case 'CHEQUE_BOOK':
      return pick(
        `**চেকবই সেবা (Cheque Book):**\n- KYC অনুমোদনের পর **১০ পাতার স্টার্টার চেকবই ফ্রি** দেওয়া হয়।\n- নতুন/অতিরিক্ত চেকবইয়ের জন্য **"New Service Request" > "Cheque Book Request"** দিন (**ফি ৳৩৪৫**, বা কার্ডসহ বান্ডেল **৳৬৯০**)।`,
        `**Cheque Book Service:**\n- New KYC-approved accounts receive a **10-leaf starter Cheque Book free**.\n- Request additional books via **"New Service Request" > "Cheque Book Request"** (**BDT 345** fee, or **BDT 690** bundled with Card Replacement).`
      );

    case 'CARD_SERVICE':
      return pick(
        `**ডেবিট কার্ড সেবা (৫ বছর মেয়াদ, বার্ষিক চার্জ ও রি-ইস্যু নিয়ম):**\n- প্রথম ডেবিট কার্ড (৫ বছর মেয়াদ) **বিনামূল্যে** ইস্যু হয়; ডেলিভারির পর Dashboard থেকে **Activate Card** ও **CVC** দেখতে পারবেন।\n- **রি-ইস্যু / হারালে (ফি ৳৩৪৫):** অ্যাকাউন্টে ৩৪৫ টাকা থাকলে আবেদন করা যাবে — **একই ১৬-ডিজিট কার্ড নম্বর** থাকবে, শুধু **নতুন CVC** পরিবর্তন হবে।\n- **বার্ষিক চার্জ:** প্রতি ১ বছর পূর্ণ হলে **৳৬৯০ বার্ষিক চার্জ** প্রযোজ্য। অ্যাকাউন্টে ৳৬৯০ না থাকলে বাকি সব সেবা ঠিক থাকবে, তবে ৳৬৯০ ডিপোজিট না হওয়া পর্যন্ত কার্ড দিয়ে কোনো কেনাকাটা করা যাবে না।\n- **৫ বছর পর Renewal:** মেয়াদ শেষে **একই কার্ড নম্বর এবং একই CVC** রেখে +৫ বছর মেয়াদে নবায়ন করা যায়।`,
        `**Debit Card Rules (5-Yr Validity, Re-issue, Renewal & Annual Charge):**\n- Starter Debit Card (5-year validity) is **FREE**; view Card Number & CVC in Dashboard/Profile after delivery.\n- **Re-issue / Lost (BDT 345):** Requires BDT 345 balance — preserves exact **same Card Number** and changes **ONLY the CVC**.\n- **Yearly Fee (BDT 690/yr):** If BDT 690 is unavailable in balance, all other account services remain normal, while **card purchases stay blocked** until BDT 690 is deposited & collected.\n- **5-Year Renewal:** Preserves **both the same Card Number AND same CVC**, extending validity by +5 years.`
      );

    case 'LOAN':
      return pick(
        `**Smart Banking PLC লোন কর্মসূচি:**\n- **CMSME:** স্মার্ট সহজ (৳১ কোটি পর্যন্ত), স্মার্ট সম্ভাবনা (৳১ কোটি), স্মার্ট সম্পদ (৳৫ কোটি), স্মার্ট ইমারত (৳১০ কোটি), আঁচল ঋণ (নারী উদ্যোক্তা ৳৫০ লাখ), স্মার্ট চলতি।\n- **আবেদন:** **"New Service Request" > "Loan Service Inquiry"** থেকে NID, আয়ের প্রমাণ ও ৬ মাসের ব্যাংক স্টেটমেন্টসহ আবেদন করুন (পরিষ্কার CIB আবশ্যক)।`,
        `**Smart Banking PLC Loans:**\n- **CMSME:** Smart Shahaj (up to 1 Cr), Shombhabona (1 Cr), Sampad (5 Cr), Emarat (10 Cr), Anchol Rin (50 Lac women entrepreneurs), Smart Chalti.\n- **Apply:** Submit **"New Service Request" > "Loan Service Inquiry"** with NID, income proof, Guarantor info, and 6-month bank statement (clean CIB required).`
      );

    case 'DPS_FDR':
      return pick(
        `**ডিপিএস ও এফডিআর নির্দেশিকা:**\n- **ডিপিএস (DPS):** মাসিক ৳৫০০ থেকে ১–১০ বছর মেয়াদী সঞ্চয়।\n- **এফডিআর (FDR):** ন্যূনতম ৳১০,০০০ মেয়াদী আমানত; বিপরীতে ৯০% পর্যন্ত লোন সুবিধা।`,
        `**DPS & FDR Accounts:**\n- **DPS:** Monthly deposits from BDT 500 for 1-10 years.\n- **FDR:** Minimum lump-sum BDT 10,000 fixed deposit with up to 90% loan-against-FDR eligibility.`
      );

    case 'COMPLAINT_SUPPORT':
      return pick(
        `**অভিযোগ ও ২৪/৭ সহায়তা:**\n- পোর্টালের **Complaints / Support** মেনু থেকে টিকিট খুলুন (সমাধান ২৪–৪৮ ঘণ্টায়)।\n- হেল্পলাইন: **16218** (+88 09610016218) | ইমেইল: **contactcenter@smartbank.com.bd**।`,
        `**Complaints & 24/7 Support:**\n- Open a ticket under **Complaints / Support** (SLA: 24-48 hours).\n- 24/7 Contact Center: **16218** (+88 09610016218) | Email: **contactcenter@smartbank.com.bd**.`
      );

    case 'ACCOUNT_OPEN':
      return pick(
        `**নতুন অ্যাকাউন্ট খোলার ধাপ:**\n1. **/register.html** বা **"New Service Request" > "Account Opening Request"** পূরণ করুন (অনন্য ইমেইল, ফোন ও NID আবশ্যক)।\n2. NID, ছবি, নমিনির NID/ছবি, ইউটিলিটি বিল ও আয়ের প্রমাণ আপলোড করুন।\n3. Smart Savings প্রাথমিক জমা ৳৫০০। KYC অনুমোদনের পর কার্ড ও স্টার্টার চেকবই পাবেন।`,
        `**How to Open an Account:**\n1. Register at **/register.html** or submit **Account Opening Request** (unique Email, Phone, and NID required).\n2. Upload NID, photos, Nominee NID/photo, Utility Bill, and Income Proof.\n3. Smart Savings minimum deposit is BDT 500. Once KYC is Approved, your starter card & cheque book are issued.`,
        `**Notun Account Kholar Niyom:**\n1. **/register.html** theke apply korun (unique Email, Phone o NID lagbe).\n2. NID, 2 copy chobi, Nominee NID/chobi, Utility Bill o Income Proof upload korun.\n3. Smart Savings initial deposit 500 BDT. KYC Approved hole card o starter cheque book paben.`
      );

    case 'DOCUMENTS_REG':
      return pick(
        `**ডকুমেন্ট ও NID আপলোড নিয়ম:**\n- ফরম্যাট: **JPG, PNG বা PDF** (সর্বোচ্চ **৫MB**, ব্যাংক স্টেটমেন্ট **১০MB**)।\n- নিবন্ধনের সময় ইমেইল, ফোন নম্বর ও NID অবশ্যই অনন্য (unique) এবং পরস্পর ভিন্ন হতে হবে।`,
        `**Document & NID Rules:**\n- Accepted formats: **JPG, PNG, or PDF** (max **5MB**, Bank Statements max **10MB**).\n- Registration requires unique Email, Phone Number, and NID that cannot be identical to each other.`,
        `**Document o NID Niyom:**\n- Format: **JPG, PNG ba PDF** (max **5MB**, Bank Statement **10MB**).\n- Registration-e Email, Phone o NID unique ebong alada hote hobe.`
      );

    case 'CONCEPT':
      if (m.includes('inflation') || m.includes('মুদ্রাস্ফীতি') || m.includes('মূল্যস্ফীতি')) {
        return pick(
          `**মুদ্রাস্ফীতি (Inflation):** সময়ের সাথে পণ্য ও সেবার সাধারণ মূল্যস্তর বেড়ে অর্থের ক্রয়ক্ষমতা কমে যাওয়াকে মুদ্রাস্ফীতি বলে। কেন্দ্রীয় ব্যাংক সুদের হার (Policy Rate) সমন্বয় করে এটি নিয়ন্ত্রণ করে।`,
          `**Inflation:** A sustained rise in the general price level of goods and services over time, reducing the purchasing power of money. Central banks manage it using interest/policy rates.`
        );
      }
      if (m.includes('cib')) {
        return pick(
          `**CIB রিপোর্ট:** বাংলাদেশ ব্যাংকের Credit Information Bureau (CIB) থেকে প্রাপ্ত ঋণগ্রহীতার পূর্ববর্তী লোনের রেকর্ড। আমাদের লোনের ক্ষেত্রে পরিষ্কার CIB (৬০ দিনের পুরোনো নয়) আবশ্যক।`,
          `**CIB Report:** Credit Information Bureau record from Bangladesh Bank showing credit history. Smart Banking loans require a clean CIB report (within 60 days).`
        );
      }
      if (m.includes('dbr')) {
        return pick(
          `**DBR (Debt Burden Ratio):** মোট মাসিক আয়ের কত শতাংশ লোনের কিস্তিতে যাচ্ছে তা পরিমাপ করে (আমাদের নীতিমালায় সর্বোচ্চ সীমা ৫৫%–৭০%)।`,
          `**DBR (Debt Burden Ratio):** Percentage of monthly income spent on debt installments (Smart Banking policy cap: 55%-70%).`
        );
      }
      break;
  }

  return pick(
    `ধন্যবাদ${userName ? ` ${userName}` : ''}। অনুগ্রহ করে প্রশ্নটি আরেকটু নির্দিষ্ট করে লিখুন — যেমন: **"ইন্টার-ব্যাংক ফি কত?"**, **"টাকা জমা দিব কীভাবে?"**, **"আমার ব্যালেন্স কত?"**, বা **"লোন ডকুমেন্টস কী লাগবে?"** — তাহলে সাথে সাথে প্রশ্নের ধরন অনুযায়ী সঠিক উত্তর দেব।`,
    `Thank you${userName ? `, ${userName}` : ''}. Please specify what you need — for example: **"What is interbank transfer fee?"**, **"How to deposit money?"**, **"What is my balance?"**, or **"Documents for loan?"** — and I will answer in that exact format.`,
    `Dhonnobad${userName ? ` ${userName}` : ''}. Apnar proshno ektu specific kore likhun — jemon **"inter-bank fee koto?"**, **"taka joma dibo kivabe?"**, **"amar balance koto?"** — tahole exact vabe uttor debo.`
  );
}

module.exports = {
  triggerAIValidation,
  getDocumentAIResults,
  getRequestAISummary,
  chatWithAIAssistant,
};
