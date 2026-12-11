/* ====================================================================
   SMART BANKING SERVICE REQUEST PORTAL - COMMON UI UTILITIES
   Sidebar, Navigation, Status Badges, and Floating AI Assistant
   ==================================================================== */

const UI = {
  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  /**
   * Shared Admin UI renderer: displays masked card number with an inline Show/Hide toggle for the full 16 digits
   */
  renderAdminCardNumberHtml(fullNumber, maskedNumber, notIssuedLabel = 'Not Issued') {
    if (!fullNumber && !maskedNumber) {
      return `<span style="color:#94a3b8; font-size:0.82rem;">${this.escapeHtml(notIssuedLabel)}</span>`;
    }
    const safeMasked = this.escapeHtml(maskedNumber || fullNumber);
    const safeFull = this.escapeHtml(fullNumber || maskedNumber);
    const isBn = this.getLanguage() === 'bn';
    return `
      <span class="admin-card-num-wrap" style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <span class="admin-card-num-text" data-masked="${safeMasked}" data-full="${safeFull}" data-visible="false" style="font-family:ui-monospace, monospace; font-weight:700; font-size:0.85rem; color:#1e293b;">${safeMasked}</span>
        ${fullNumber ? `
          <button type="button" onclick="window.UI.toggleCardVisibility(this)" title="${isBn ? 'সম্পূর্ণ কার্ড নম্বর দেখুন / লুকান' : 'Show / Hide full 16-digit card number'}" style="background:#f1f5f9; border:1px solid #cbd5e1; color:#334155; border-radius:4px; padding:1px 6px; font-size:0.7rem; font-weight:700; cursor:pointer;">
            👁️ ${isBn ? 'দেখুন' : 'Show'}
          </button>
        ` : ''}
      </span>
    `;
  },

  toggleCardVisibility(btn) {
    const wrap = btn ? btn.closest('.admin-card-num-wrap') : null;
    if (!wrap) return;
    const span = wrap.querySelector('.admin-card-num-text');
    if (!span) return;
    const isBn = this.getLanguage() === 'bn';
    const nextVisible = span.getAttribute('data-visible') !== 'true';
    span.setAttribute('data-visible', String(nextVisible));
    span.textContent = nextVisible ? span.getAttribute('data-full') : span.getAttribute('data-masked');
    btn.textContent = nextVisible ? `🙈 ${isBn ? 'লুকান' : 'Hide'}` : `👁️ ${isBn ? 'দেখুন' : 'Show'}`;
  },

  renderAdminCardCvcHtml(cvc, emptyLabel = 'N/A') {
    if (!cvc) {
      return `<span style="color:#94a3b8; font-size:0.78rem;">${this.escapeHtml(emptyLabel)}</span>`;
    }
    const safeCvc = this.escapeHtml(cvc);
    const isBn = this.getLanguage() === 'bn';
    return `
      <span class="admin-card-cvc-wrap" style="display:inline-flex; align-items:center; gap:5px;">
        <span class="admin-card-cvc-text" data-full="${safeCvc}" data-visible="false" style="font-family:ui-monospace, monospace; font-weight:700; font-size:0.82rem; color:#1e293b;">***</span>
        <button type="button" onclick="window.UI.toggleCvcVisibility(this)" title="${isBn ? 'CVC দেখুন / লুকান' : 'Show / Hide CVC'}" style="background:#f1f5f9; border:1px solid #cbd5e1; color:#334155; border-radius:4px; padding:1px 5px; font-size:0.68rem; font-weight:700; cursor:pointer;">
          👁️ ${isBn ? 'দেখুন' : 'Show'}
        </button>
      </span>
    `;
  },

  toggleCvcVisibility(btn) {
    const wrap = btn ? btn.closest('.admin-card-cvc-wrap') : null;
    if (!wrap) return;
    const span = wrap.querySelector('.admin-card-cvc-text');
    if (!span) return;
    const isBn = this.getLanguage() === 'bn';
    const nextVisible = span.getAttribute('data-visible') !== 'true';
    span.setAttribute('data-visible', String(nextVisible));
    span.textContent = nextVisible ? span.getAttribute('data-full') : '***';
    btn.textContent = nextVisible ? `🙈 ${isBn ? 'লুকান' : 'Hide'}` : `👁️ ${isBn ? 'দেখুন' : 'Show'}`;
  },

  /**
   * Generates color-coded status badge HTML matching blueprint Section 10
   */
  renderStatusBadge(status) {
    const s = status || 'Draft';
    let badgeClass = 'badge-draft';

    switch (s) {
      case 'Submitted':
        badgeClass = 'badge-submitted';
        break;
      case 'Document Review':
        badgeClass = 'badge-doc-review';
        break;
      case 'AI Validation':
        badgeClass = 'badge-ai-validation';
        break;
      case 'Pending Admin Review':
        badgeClass = 'badge-pending-admin';
        break;
      case 'Approved':
        badgeClass = 'badge-approved';
        break;
      case 'Completed':
        badgeClass = 'badge-completed';
        break;
      case 'Correction Required':
        badgeClass = 'badge-correction';
        break;
      case 'Rejected':
        badgeClass = 'badge-rejected';
        break;
      case 'Cancelled':
        badgeClass = 'badge-cancelled';
        break;
      case 'Open':
        badgeClass = 'badge-submitted';
        break;
      case 'In Review':
        badgeClass = 'badge-doc-review';
        break;
      case 'Resolved':
        badgeClass = 'badge-completed';
        break;
      case 'Closed':
        badgeClass = 'badge-draft';
        break;
      case 'Suspicious':
        badgeClass = 'badge-rejected';
        break;
      case 'Under_Review':
        badgeClass = 'badge-doc-review';
        break;
      case 'Normal':
        badgeClass = 'badge-approved';
        break;
      case 'Cleared':
        badgeClass = 'badge-completed';
        break;
      case 'Dispatched':
      case 'Ready for Pickup':
        badgeClass = 'badge-doc-review';
        break;
      case 'Delivered':
      case 'Active':
        badgeClass = 'badge-approved';
        break;
      case 'Inactive':
      case 'Pending Pickup':
        badgeClass = 'badge-pending-admin';
        break;
      case 'Blocked':
        badgeClass = 'badge-rejected';
        break;
      default:
        badgeClass = 'badge-draft';
    }

    const isBn = (localStorage.getItem('smartbank_portal_lang') || 'bn') === 'bn';
    const statusMap = {
      'Draft': { bn: 'খসড়া', en: 'Draft' },
      'Submitted': { bn: 'জমা হয়েছে', en: 'Submitted' },
      'Document Review': { bn: 'ডকুমেন্ট রিভিউ', en: 'Document Review' },
      'AI Validation': { bn: 'এআই ভ্যালিডেশন', en: 'AI Validation' },
      'Pending Admin Review': { bn: 'অফিসার রিভিউ অপেক্ষমাণ', en: 'Pending Admin Review' },
      'Ready for Pickup': { bn: 'ব্রাঞ্চে প্রস্তুত', en: 'Ready for Pickup' },
      'Approved': { bn: 'অনুমোদিত', en: 'Approved' },
      'Completed': { bn: 'সম্পন্ন', en: 'Completed' },
      'Correction Required': { bn: 'সংশোধন আবশ্যক', en: 'Correction Required' },
      'Rejected': { bn: 'বাতিল', en: 'Rejected' },
      'Cancelled': { bn: 'বাতিলকৃত', en: 'Cancelled' },
      'In Review': { bn: 'পর্যালোচনাধীন', en: 'In Review' },
      'Resolved': { bn: 'সমাধানকৃত', en: 'Resolved' },
      'Closed': { bn: 'বন্ধ', en: 'Closed' },
      'Dispatched': { bn: 'ডেলিভারিতে প্রেরিত', en: 'Dispatched' },
      'Delivered': { bn: 'ডেলিভারি সম্পন্ন', en: 'Delivered' },
      'Active': { bn: 'সক্রিয় (Active)', en: 'Active' },
      'Inactive': { bn: 'অ্যাক্টিভেশনের অপেক্ষায়', en: 'Ready to Activate' },
      'Pending Pickup': { bn: 'ব্রাঞ্চ পিকআপের অপেক্ষায়', en: 'Pending Pickup' },
      'Blocked': { bn: 'ব্লককৃত (Blocked)', en: 'Blocked' },
      'Not Issued': { bn: 'ইস্যু হয়নি', en: 'Not Issued' }
    };
    const displayLabel = statusMap[s] ? (isBn ? statusMap[s].bn : statusMap[s].en) : s;

    return `<span class="badge ${badgeClass}" data-status="${s}">${displayLabel}</span>`;
  },

  formatDateTime(isoString) {
    if (!isoString) return 'N/A';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  },

  formatDateOnly(isoString) {
    if (!isoString) return 'N/A';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  },

  formatCurrency(amount, currency = 'BDT') {
    const num = parseFloat(amount || 0);
    return `${currency} ${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  },

  getLanguage() {
    return localStorage.getItem('smartbank_portal_lang') || 'bn';
  },

  // Comprehensive Bilingual Dictionary (Bengali <-> English)
  dictionary: {
    bnToEn: {
      "স্মার্ট ও নিরাপদ ব্যাংকিংয়ের <span>নতুন দিগন্ত</span>": "A New Era of <span>Smart & Secure Banking</span>",
      "স্মার্ট ও নিরাপদ ব্যাংকিংয়ের নতুন দিগন্ত": "A New Era of Smart & Secure Banking",
      "ঘরে বসেই সহজে অ্যাকাউন্ট ওপেনিং, তাৎক্ষণিক ই-কেওয়াইসি ভেরিফিকেশন, স্লিপ ডিপোজিট এবং নিরাপদ ডিজিটাল ফান্ড ট্রান্সফার সুবিধা।": "Seamless digital account opening, instant e-KYC verification, slip deposits, and secure digital fund transfers.",
      "🏦 অনলাইনে অ্যাকাউন্ট খুলুন": "🏦 Open Account Online",
      "🔑 ইন্টারনেট ব্যাংকিং লগইন": "🔑 Internet Banking Login",
      "🛡️ ব্যাংক অফিসার পোর্টাল": "🛡️ Bank Officer Portal",
      "📞 হেল্পলাইন:": "📞 Helpline:",
      "লগইন করুন": "Sign In",
      "+ নতুন অ্যাকাউন্ট খুলুন": "+ Open New Account",
      "অ্যাকাউন্ট ও ডিপোজিট সেবা": "Account & Deposit Services",
      "স্মার্ট সেভিংস, কারেন্ট ও সেলারি অ্যাকাউন্ট। মাত্র ৫০০ টাকা প্রাথমিক জমায় তাৎক্ষণিক ডিজিটাল আবেদন।": "Smart Savings, Current & Salary Accounts. Instant digital application with only 500 BDT initial deposit.",
      "আবেদন করুন →": "Apply Now →",
      "আবেদন করুন &rarr;": "Apply Now &rarr;",
      "কার্ড সেবা ও রিপ্লেসমেন্ট": "Card Services & Replacement",
      "ডুয়াল কারেন্সি ডেবিট ও ক্রেডিট কার্ড। ঢাকা বিভাগে ৪ দিন এবং ঢাকার বাইরে ৫-৬ দিনের মধ্যে শাখা ডেলিভারি।": "Dual currency debit & credit cards. Branch delivery within 4 days in Dhaka and 5-6 days nationwide.",
      "কার্ড সেবা দেখুন →": "Explore Cards →",
      "কার্ড সেবা দেখুন &rarr;": "Explore Cards &rarr;",
      "চেকবই রিকোয়েস্ট": "Cheque Book Request",
      "স্বাক্ষর ভেরিফিকেশনের মাধ্যমে ২০, ৫০ বা ১০০ পাতার চেকবই অর্ডার করুন এবং নির্ধারিত শাখায় গ্রহণ করুন।": "Order 20, 50, or 100-leaf personalized cheque books with signature verification.",
      "চেকবই অর্ডার →": "Order Cheque Book →",
      "চেকবই অর্ডার &rarr;": "Order Cheque Book &rarr;",
      "রিটেইল ও পার্সোনাল লোন": "Retail & Personal Loans",
      "চাকরিজীবী ও ব্যবসায়ীদের জন্য সহজ শর্তে পার্সোনাল লোন, অটো লোন ও হোম লোন সুবিধা।": "Personal loans, auto loans, and home loans with easy terms for salaried and business clients.",
      "লোন যোগ্যতা যাচাই →": "Check Eligibility →",
      "লোন যোগ্যতা যাচাই &rarr;": "Check Eligibility &rarr;",
      "জরুরি কার্ড ব্লকিং বা কাস্টমার সাপোর্ট?": "Emergency Card Blocking or Support?",
      "কার্ড হারিয়ে গেলে বা অননুমোদিত লেনদেনের ক্ষেত্রে অবিলম্বে আমাদের কল সেন্টারে যোগাযোগ করুন।": "Contact our 24/7 call center immediately in case of lost cards or suspicious transactions.",
      "অভিযোগ দাখিল করুন": "Submit Complaint",
      "Smart Banking PLC Bangladesh — লাইসেন্সপ্রাপ্ত আধুনিক ডিজিটাল ব্যাংকিং পোর্টাল।": "Smart Banking PLC Bangladesh — Licensed modern digital banking portal.",
      "গ্রাহক ইন্টারনেট ব্যাংকিং": "Customer Internet Banking",
      "আপনার ব্যাংকিং অ্যাকাউন্ট ও ডিজিটাল সেবা ব্যবস্থাপনায় প্রবেশ করুন": "Sign in to manage your banking account and digital services",
      "ইমেইল ঠিকানা": "Email Address",
      "পাসওয়ার্ড": "Password",
      "🔑 লগইন করুন": "🔑 Sign In",
      "নতুন গ্রাহক?": "New customer?",
      "এখানে নতুন অ্যাকাউন্ট খুলুন": "Open an account here",
      "ব্যাংক অফিসার পোর্টাল লগইন →": "Bank Officer Portal Login →",
      "ব্যাংক অফিসার পোর্টাল লগইন &rarr;": "Bank Officer Portal Login &rarr;",
      "ব্যাংক অফিসার পোর্টাল": "Bank Officer Portal",
      "কর্মকর্তার ইমেইল ও পাসওয়ার্ড দিয়ে এডমিন ড্যাশবোর্ডে প্রবেশ করুন": "Sign in with your officer credentials to access admin dashboard",
      "অফিসার ইমেইল ঠিকানা": "Officer Email Address",
      "গ্রাহক লগইন পোর্টালে যান →": "Go to Customer Portal →",
      "গ্রাহক লগইন পোর্টালে যান &rarr;": "Go to Customer Portal &rarr;",
      "অনলাইন ব্যাংক অ্যাকাউন্ট আবেদন": "Online Bank Account Application",
      "জাতীয় পরিচয়পত্র ও প্রয়োজনীয় ডকুমেন্ট দিয়ে ঘরে বসেই অ্যাকাউন্ট খুলুন": "Open your bank account from home with NID and required documents",
      "১. সাধারণ ও যোগাযোগের তথ্য": "1. General & Contact Information",
      "২. নমিনি ও ব্যক্তিগত তথ্য": "2. Nominee & Personal Information",
      "📁 ৩. ছবি ও ডকুমেন্ট আপলোড": "📁 3. Photo & Document Upload",
      "১. আবেদনকারীর পাসপোর্ট সাইজ ছবি": "1. Applicant Passport Photo",
      "২. আবেদনকারীর নমুনা স্বাক্ষর": "2. Specimen Signature",
      "৩. জাতীয় পরিচয়পত্র - সামনের অংশ": "3. National ID - Front Side",
      "৪. জাতীয় পরিচয়পত্র - পেছনের অংশ": "4. National ID - Back Side",
      "৫. নমিনির পাসপোর্ট সাইজ ছবি": "5. Nominee Passport Photo",
      "৬. নমিনির পরিচয়পত্র / জন্মনিবন্ধন": "6. Nominee ID / Birth Certificate",
      "৭. বর্তমান ঠিকানার প্রমাণ (ইউটিলিটি বিল)": "7. Proof of Current Address (Utility Bill)",
      "৮. আয়ের উৎসের প্রমাণ": "8. Proof of Income Source",
      "📝 আবেদন ও কেওয়াইসি সাবমিট করুন": "📝 Submit Application & KYC",
      "পূর্বেই অ্যাকাউন্ট আছে?": "Already have an account?",
      "সরাসরি লগইন করুন": "Sign In directly",
      "মোট অ্যাকাউন্ট ব্যালেন্স": "Total Account Balance",
      "অ্যাকাউন্ট নম্বর": "Account Number",
      "📥 ডিপোজিট করুন": "📥 Deposit",
      "📤 ফান্ড ট্রান্সফার": "📤 Fund Transfer",
      "টাকা ডিপোজিট": "Deposit Money",
      "ব্যাংক / bKash স্লিপ আপলোড": "Bank / bKash Slip Upload",
      "ফান্ড ট্রান্সফার": "Fund Transfer",
      "অন্য অ্যাকাউন্টে টাকা পাঠান": "Transfer Money to Another Account",
      "আমার কেওয়াইসি": "My KYC",
      "আপলোডকৃত ডকুমেন্ট ও স্ট্যাটাস": "Uploaded Documents & Status",
      "নতুন সার্ভিস রিকোয়েস্ট": "New Service Request",
      "কার্ড, চেকবই ও লোন আবেদন": "Card, Cheque & Loan Requests",
      "আমার অ্যাকাউন্ট বিবরণী": "My Account Details",
      "আমার অ্যাকাউন্ট বিবরণী (Account Details)": "My Account Details",
      "অ্যাকাউন্টের ধরন:": "Account Type:",
      "অ্যাকাউন্ট নম্বর:": "Account Number:",
      "বর্তমান ব্যালেন্স:": "Current Balance:",
      "গ্রাহক রেফারেন্স:": "Customer Reference:",
      "অ্যাকাউন্ট হোল্ডার:": "Account Holder:",
      "+ ডিপোজিট জমা দিন": "+ Make Deposit",
      "সাম্প্রতিক লেনদেন": "Recent Transactions",
      "সব দেখুন →": "View All →",
      "সব দেখুন &rarr;": "View All &rarr;",
      "আমার সার্ভিস আবেদনসমূহ": "My Service Requests",
      "সকল আবেদন →": "View All →",
      "সকল আবেদন &rarr;": "View All &rarr;",
      "🪪 আমার কেওয়াইসি ও ডকুমেন্টস": "🪪 My KYC & Documents",
      "আপলোডকৃত পরিচয়পত্র ও ডকুমেন্টস": "Uploaded Identification & Documents",
      "সকল ফাইল ব্যাংক সার্ভারে এনক্রিপ্টেড সংরক্ষিত": "All files encrypted on bank servers",
      "ডকুমেন্ট পুনরায় আপলোড করুন": "Re-upload Document",
      "ডকুমেন্টের ধরন নির্বাচন করুন": "Select Document Type",
      "আবেদনকারীর পাসপোর্ট ছবি": "Applicant Passport Photo",
      "জাতীয় পরিচয়পত্র - সামনের অংশ": "National ID - Front Side",
      "জাতীয় পরিচয়পত্র - পেছনের অংশ": "National ID - Back Side",
      "আবেদনকারীর নমুনা স্বাক্ষর": "Specimen Signature",
      "নমিনির পাসপোর্ট ছবি": "Nominee Passport Photo",
      "নমিনির পরিচয়পত্র / জন্মনিবন্ধন": "Nominee ID / Birth Certificate",
      "বর্তমান ঠিকানার প্রমাণ (ইউটিলিটি বিল)": "Proof of Current Address (Utility Bill)",
      "আয়ের উৎসের প্রমাণ": "Proof of Income Source",
      "📤 নতুন ফাইল আপলোড করুন": "📤 Upload New File",
      "👤 গ্রাহক প্রোফাইল ও কেওয়াইসি তথ্য": "👤 Customer Profile & KYC Details",
      "ব্যক্তিগত ও ব্যাংকিং তথ্যাবলী": "Personal & Banking Information",
      "🪪 কেওয়াইসি ডকুমেন্টস দেখুন →": "🪪 View KYC Documents →",
      "🪪 কেওয়াইসি ডকুমেন্টস দেখুন &rarr;": "🪪 View KYC Documents &rarr;",
      "গ্রাহক রেফারেন্স আইডি": "Customer Reference ID",
      "পূর্ণ নাম": "Full Name",
      "পিতার নাম": "Father's Name",
      "মাতার নাম": "Mother's Name",
      "বর্তমান ঠিকানা": "Present Address",
      "মোবাইল নম্বর": "Mobile Number",
      "💾 প্রোফাইল তথ্য সংরক্ষণ করুন": "💾 Save Profile Information",
      "👥 নিবন্ধিত গ্রাহক তালিকা": "👥 Registered Customer Directory",
      "সকল ব্যাংক গ্রাহক": "All Bank Customers",
      "নাম, অ্যাকাউন্ট নম্বর বা কাস্টমার রেফারেন্স দিয়ে অনুসন্ধান করুন": "Search by name, account number or reference",
      "গ্রাহক অনুসন্ধান করুন...": "Search customers...",
      "গ্রাহক রেফারেন্স": "Reference",
      "নাম ও যোগাযোগ": "Name & Contact",
      "অ্যাকাউন্টের ধরন": "Account Type",
      "ব্যালেন্স": "Balance",
      "কেওয়াইসি স্ট্যাটাস": "KYC Status",
      "রেজিস্ট্রেশন তারিখ": "Registered Date",
      "অ্যাকশন": "Action",
      "কেওয়াইসি রিভিউ →": "Review KYC →",
      "কেওয়াইসি রিভিউ &rarr;": "Review KYC &rarr;",
      "🪪 কেওয়াইসি ভেরিফিকেশন ডেস্ক": "🪪 KYC Verification Desk",
      "অপেক্ষমাণ আবেদন": "Pending Applications",
      "অনুমোদিত গ্রাহক": "Approved Customers",
      "বাতিলকৃত আবেদন": "Rejected Applications",
      "ফিল্টার:": "Filter:",
      "সকল আবেদন": "All Applications",
      "অপেক্ষমাণ": "Pending",
      "অনুমোদিত": "Approved",
      "বাতিলকৃত": "Rejected",
      "🔄 রিফ্রেশ": "🔄 Refresh",
      "আবেদনকারী তালিকা": "Applicant List",
      "নাম ও ইমেইল": "Name & Email",
      "ডকুমেন্ট সংখ্যা": "Documents",
      "আবেদনের তারিখ": "Application Date",
      "যাচাই করুন →": "Review →",
      "যাচাই করুন &rarr;": "Review →",
      "আবেদনকারীর তথ্য ও ডকুমেন্টস": "Applicant Information & Documents",
      "সংযুক্ত ডকুমেন্টস:": "Attached Documents:",
      "অ্যাডমিন সিদ্ধান্ত ও ভেরিফিকেশন:": "Admin Decision & Verification:",
      "মন্তব্য বা বাতিলের কারণ:": "Remarks / Reason:",
      "❌ আবেদন বাতিল করুন": "❌ Reject Application",
      "⚠️ অতিরিক্ত ডকুমেন্ট তলব করুন": "⚠️ Request Additional Docs",
      "✅ কেওয়াইসি অনুমোদন ও অ্যাকাউন্ট সক্রিয় করুন": "✅ Approve KYC & Activate",
      "💵 ডিপোজিট ভেরিফিকেশন কিউ": "💵 Deposit Verification Queue",
      "পেন্ডিং ও বিগত ডিপোজিট রিকোয়েস্টসমূহ": "Pending & Past Deposit Requests",
      "আইডি": "ID",
      "গ্রাহক ও অ্যাকাউন্ট": "Customer & Account",
      "পরিমাণ": "Amount",
      "পদ্ধতি": "Method",
      "TrxID": "TrxID",
      "প্রেরক": "Sender",
      "স্ট্যাটাস": "Status",
      "তারিখ": "Date",
      "যাচাই ও ক্রেডিট →": "Verify & Credit →",
      "যাচাই ও ক্রেডিট &rarr;": "Verify & Credit &rarr;",
      "স্লিপ দেখুন 📄": "View Slip 📄",
      "ডিপোজিট স্লিপ যাচাই": "Deposit Slip Verification",
      "সংযুক্ত ডিপোজিট স্লিপ:": "Attached Deposit Slip:",
      "অ্যাডমিন মন্তব্য:": "Admin Remarks:",
      "❌ ডিপোজিট বাতিল করুন": "❌ Reject Deposit",
      "✅ অনুমোদন ও অ্যাকাউন্টে জমা করুন": "✅ Approve & Credit Account",
      "🏛️ ব্যাংকিং সেবাসমূহ ও ডকুমেন্ট নির্দেশিকা": "🏛️ Banking Services & Document Requirements",
      "কনফিগারকৃত ব্যাংকিং সেবা তালিকা": "Configured Banking Services Catalogue",
      "১০টি প্রমিত ব্যাংকিং সেবা ক্যাটাগরি এবং সংযুক্ত ডকুমেন্ট ভেরিফিকেশন নিয়মাবলী": "10 standard banking service categories and attached document verification rules",
      "সার্ভিস কোড": "Service Code",
      "সেবার নাম": "Service Name",
      "ক্যাটাগরি": "Category",
      "বিবরণ": "Description",
      "প্রসেসিং সময়": "Processing Time",
      "প্রয়োজনীয় ডকুমেন্ট": "Required Documents",
      "💳 লাইভ ব্যাংকিং ট্রানজেকশন লেজার": "💳 Live Banking Transaction Ledger",
      "লেনদেন রেফারেন্স ও ট্রানজেকশন ইতিহাস": "Transaction References & History",
      "লেনদেন আইডি": "TxID",
      "অ্যাকাউন্ট": "Account",
      "লেনদেনের ধরন": "Transaction Type",
      "ডিপোজিট": "Deposit",
      "উইথড্রয়াল": "Withdrawal",
      "ট্রান্সফার": "Transfer",
      "ফি / চার্জ": "Fee / Charge",
      "রেফারেন্স / নোট": "Reference / Note",
      "সময় ও তারিখ": "Date & Time",
      "🗂️ অ্যাকাউন্ট ক্লোজার রিভিউ কিউ": "🗂️ Account Closure Review Queue",
      "আবেদন রেফারেন্স": "Request ID",
      "আবেদনের কারণ": "Reason",
      "ব্যালেন্স নিষ্পত্তি": "Balance Settlement",
      "পর্যালোচনা ও অনুমোদন →": "Review & Approve →",
      "পর্যালোচনা ও অনুমোদন &rarr;": "Review & Approve &rarr;",
      "নিরাপদ সাইন আউট": "Secure Sign Out",
      "লগআউট": "Sign Out",
      "অ্যাডমিন ড্যাশবোর্ড": "Admin Dashboard",
      "গ্রাহক ইন্টারনেট ব্যাংকিং": "Customer Internet Banking",
      "মোট গ্রাহক": "Total Customers",
      "কেওয়াইসি পেন্ডিং": "KYC Pending",
      "ডিপোজিটসমূহ": "Deposits",
      "সার্ভিস আবেদনসমূহ": "Service Requests",
      "সাম্প্রতিক লেনদেন": "Recent Transactions",
      "অপেক্ষমাণ ভেরিফিকেশন": "Pending Verifications",
      "সব দেখুন": "View All",
      "সার্ভিস রিকোয়েস্ট": "Service Requests",
      "সাম্প্রতিক অ্যালার্ট": "Recent Alerts",
      "লেনদেন কার্যক্রম": "Transaction Activity",
      "ক্যাটাগরি অনুযায়ী আবেদন": "Requests by Category",
      "আবেদন আইডি": "Request ID",
      "গ্রাহক": "Customer",
      "সেবার ধরন": "Service Type",
      "দাখিলের সময়": "Submitted",
      "যাচাই": "Verify",
      "ওভারভিউ": "Overview",
      "🏠 / ওভারভিউ": "🏠 / Overview",
      "লোড হচ্ছে...": "Loading...",
      "অনুগ্রহ করে অপেক্ষা করুন...": "Please wait...",
      "কোনো তথ্য পাওয়া যায়নি।": "No data found.",
      "কোনো আবেদন পাওয়া যায়নি।": "No requests found.",
      "কোনো গ্রাহক পাওয়া যায়নি।": "No customers found.",
      "কিউতে কোনো অপেক্ষমাণ আবেদন নেই।": "No pending requests in queue.",
      "টাকা পাঠান": "Send Money",
      "প্রাপকের অ্যাকাউন্ট নম্বর": "Recipient Account Number",
      "ট্রান্সফারের পরিমাণ": "Transfer Amount",
      "রেফারেন্স / নোট": "Reference / Note",
      "📤 তাৎক্ষণিক ফান্ড ট্রান্সফার সম্পন্ন করুন": "📤 Complete Instant Transfer",
      "আমার লেনদেন হিস্ট্রি": "My Transaction History",
      "নতুন ডিপোজিট সাবমিট করুন": "Submit New Deposit",
      "আপনার রিসিভার অ্যাকাউন্ট নম্বর:": "Your Receiving Account Number:",
      "ডিপোজিটের পরিমাণ": "Deposit Amount",
      "ডিপোজিট মেথড": "Deposit Method",
      "প্রেরকের নাম ও মোবাইল নম্বর": "Sender Name & Mobile",
      "ট্রানজেকশন আইডি (TrxID)": "Transaction ID (TrxID)",
      "ডিপোজিটের তারিখ": "Deposit Date",
      "ডিপোজিট স্লিপ / মানি রিসিট আপলোড": "Deposit Slip / Receipt Upload",
      "📥 ডিপোজিট রিকোয়েস্ট জমা দিন": "📥 Submit Deposit Request",
      "নতুন অভিযোগ বা জিজ্ঞাসা দাখিল করুন": "Submit a New Complaint or Query",
      "অভিযোগের ক্যাটাগরি": "Complaint Category",
      "বিষয়": "Subject",
      "বিস্তারিত বিবরণ": "Detailed Description",
      "অভিযোগ দাখিল করুন →": "Submit Complaint Ticket →",
      "অভিযোগ দাখিল করুন &rarr;": "Submit Complaint Ticket &rarr;",
      "আমার দাখিলকৃত অভিযোগসমূহ ও সমাধান": "My Registered Complaints & Resolutions",
      "টিকেট #": "Ticket #",
      "দাখিলের তারিখ": "Submitted Date",
      "ব্যাংকের সমাধান মন্তব্য": "Resolution Remarks",
      "আবেদন আইডি": "Request ID",
      "গ্রাহকের নাম ও রেফারেন্স": "Customer Name & Ref",
      "ডকুমেন্টস": "Documents",
      "⚙️ ফি ম্যানেজমেন্ট": "⚙️ Fee Management",
      "অনলাইন ব্যাংক অ্যাকাউন্ট আবেদন ও ই-কেওয়াইসি": "Online Bank Account Application & e-KYC",
      "বাংলাদেশ ব্যাংকের নিয়ম অনুযায়ী সঠিক তথ্য ও প্রয়োজনীয় কাগজপত্র সংযুক্ত করে আবেদন সম্পন্ন করুন।": "Complete your application with accurate details and required KYC documents.",
      "১. আবেদনকারীর ব্যক্তিগত তথ্য": "1. Personal Information",
      "২. নমিনির তথ্য": "2. Nominee Information",
      "৩. ছবি ও ডকুমেন্ট আপলোড": "3. Photo & Document Upload",
      "আবেদনকারীর পূর্ণ নাম": "Full Legal Name",
      "পিতার নাম": "Father's Name",
      "মাতার নাম": "Mother's Name",
      "জন্ম তারিখ": "Date of Birth",
      "জাতীয় পরিচয়পত্র নম্বর": "NID Number",
      "পেশা ও মাসিক আয়": "Occupation & Monthly Income",
      "বর্তমান ঠিকানা": "Present Address",
      "স্থায়ী ঠিকানা": "Permanent Address",
      "নমিনির নাম": "Nominee Name",
      "সম্পর্ক": "Relationship",
      "নমিনির NID / জন্মনিবন্ধন নম্বর": "Nominee NID / Birth Cert No",
      "চাকরিজীবী": "Salaried",
      "ব্যবসায়ী": "Business",
      "পেশাজীবী": "Self-employed",
      "শিক্ষার্থী": "Student",
      "গৃহিণী": "Homemaker",
      "স্বামী / স্ত্রী": "Spouse",
      "পিতা": "Father",
      "মাতা": "Mother",
      "পুত্র": "Son",
      "কন্যা": "Daughter",
      "ভাই": "Brother",
      "বোন": "Sister",
      "অন্যান্য": "Other",
      "🔑 লগইন": "🔑 Sign In",
      "টাকা উত্তোলন": "Withdraw Money",
      "চেকের মাধ্যমে নগদ উত্তোলন": "Cash Withdrawal via Cheque",
      "ক্যাশ উত্তোলন ভেরিফিকেশন": "Cash Withdrawals",
      "চেক দ্বারা নগদ টাকা উত্তোলন": "Cash Withdrawal by Cheque",
      "নগদ উত্তোলনের আবেদনপত্র": "Cash Withdrawal Request Form",
      "উত্তোলনের পরিমাণ": "Withdrawal Amount",
      "চেক নম্বর": "Cheque Number",
      "চেকের তারিখ": "Cheque Date",
      "প্রাপকের নাম": "Payee Name",
      "চেকের ছবি আপলোড": "Cheque Image Upload",
      "আমার নগদ উত্তোলনের ইতিহাস ও স্ট্যাটাস": "My Withdrawal History & Status",
      "ক্যাশ পরিশোধিত": "Cash Paid",
      "যাচাইাধীন": "Under Review",
      "অপেক্ষমাণ চেক আবেদন": "Pending Cheque Requests",
      "বাতিলকৃত আবেদন": "Rejected Requests",
      "রশিদ / অ্যাকশন": "Receipt / Action",
      "রশিদ দেখুন": "View Receipt",
      "রসিদ প্রিন্ট করুন": "Print Receipt",
      "অফিসিয়াল ক্যাশ উত্তোলন রসিদ": "Official Cash Payment Receipt",
      "টেলার ও ক্যাশ অপারেশনস": "Teller & Cash Operations",
      "রিয়েল-টাইম গ্রাহক ও ব্যালেন্স তথ্য": "Real-time Customer & Balance Info",
      "অ্যাডমিন ওয়ার্কস্পেস": "Admin Workspace",
      "অ্যাডমিন ওয়ার্কস্পেস": "Admin Workspace",
      "গ্রাহক ডিরেক্টরি": "Customer Directory",
      "কেওয়াইসি ভেরিফিকেশন": "KYC Verifications",
      "ডিপোজিট ভেরিফিকেশন": "Deposit Verifications",
      "ব্যবহারযোগ্য ব্যালেন্স": "Available Balance",
      "উপলব্ধ ব্যালেন্স": "Available Balance",
      "অ্যাকাউন্ট হোল্ডার": "Account Holder",
      "আবেদন জমা হচ্ছে...": "Submitting Request...",
      "এই জাতীয় পরিচয়পত্র (NID) নম্বরটি দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা হয়েছে। একই NID নম্বর দিয়ে একাধিক অ্যাকাউন্ট খোলা যাবে না।": "An account already exists with this National ID (NID) number. Multiple accounts cannot be created with the same NID.",
      "এই ইমেইল ঠিকানাটি দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা হয়েছে। অন্য একটি ইমেইল ঠিকানা ব্যবহার করুন।": "An account already exists with this email address. Please use a different email.",
      "এই মোবাইল নম্বরটি দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা হয়েছে। একই মোবাইল নম্বর দিয়ে অন্য কেউ অ্যাকাউন্ট খুলতে পারবে না।": "An account already exists with this mobile number. Multiple accounts cannot be opened with the same phone number.",
      "ইমেইল, মোবাইল নম্বর এবং জাতীয় পরিচয়পত্র (NID) নম্বর কোনোভাবেই পরস্পর এক হতে পারবে না। প্রতিটির জন্য আলাদা তথ্য প্রদান করুন।": "Email, Mobile Number, and National ID (NID) cannot be identical to each other. Please provide unique information for each.",
      "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।": "Password must be at least 6 characters long.",
      "ভুল ইমেইল বা পাসওয়ার্ড।": "Invalid email or password.",
      "ভুল ইমেইল বা পাসওয়ার্ড।": "Invalid email or password."
    },
    enToBn: {}
  },

  _initDict() {
    if (Object.keys(this.dictionary.enToBn).length === 0) {
      for (const [bn, en] of Object.entries(this.dictionary.bnToEn)) {
        this.dictionary.enToBn[en] = bn;
        const cleanBn = bn.replace(/<[^>]+>/g, '').trim();
        const cleanEn = en.replace(/<[^>]+>/g, '').trim();
        if (cleanEn && cleanBn) {
          this.dictionary.enToBn[cleanEn] = cleanBn;
        }
      }
    }
  },

  setPortalLanguage(lang) {
    if (lang !== 'bn' && lang !== 'en') lang = 'bn';
    localStorage.setItem('smartbank_portal_lang', lang);
    localStorage.setItem('smartbank_ai_lang', lang);
    this.aiLang = lang;

    // Update switcher buttons UI immediately
    document.querySelectorAll('.lang-switch-pill .lang-btn').forEach(btn => {
      if ((lang === 'bn' && (btn.classList.contains('lang-btn-bn') || btn.innerText.includes('বাংলা'))) ||
          (lang === 'en' && (btn.classList.contains('lang-btn-en') || btn.innerText.includes('English')))) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    const aiWidget = document.getElementById('floatingAIWidget');
    if (aiWidget) {
      aiWidget.querySelectorAll('.ai-lang-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.lang === lang);
      });
      if (!this.chatHistory || this.chatHistory.length === 0) {
        const user = window.Auth.getUser() || {};
        this.renderAIWelcomeMessage((user.full_name || 'there').split(' ')[0]);
      }
    }

    if (this.currentSidebarType === 'customer') {
      this.renderCustomerSidebar(this.activeSidebarPage);
    } else if (this.currentSidebarType === 'admin') {
      this.renderAdminSidebar(this.activeSidebarPage);
    }

    this.applyPortalTranslations();

    // Call dynamic loaders if available on the current page
    const loaders = [
      'loadApplications',
      'loadClosureQueue',
      'loadReport',
      'loadCustomers',
      'loadDeposits',
      'loadServices',
      'loadKYCData',
      'loadTransactions',
      'loadRequests',
      'loadComplaints',
      'loadDashboardData',
      'initDashboard',
      'loadProfile',
      'loadClosureRequests',
      'loadClosureStatus',
      'loadWithdrawals',
      'loadCardsCheques',
      'initPage',
      'loadDashboard'
    ];
    loaders.forEach(fnName => {
      if (typeof window[fnName] === 'function') {
        try { window[fnName](); } catch (e) {}
      }
    });

    if (typeof window.onPortalLanguageChange === 'function') {
      try { window.onPortalLanguageChange(lang); } catch (e) {}
    }

    document.dispatchEvent(new CustomEvent('portalLanguageChanged', { detail: { lang } }));
  },

  isHomePage() {
    const p = (window.location.pathname || '').toLowerCase();
    return p === '/' || p === '' || p.endsWith('/index.html') || p === '/index.html' || p === 'index.html';
  },

  mountLanguageSwitcher() {
    // Remove existing switchers from DOM
    document.querySelectorAll('.lang-switch-pill').forEach(el => el.remove());
    const floatWrap = document.getElementById('floating-lang-pill-wrap');
    if (floatWrap) floatWrap.remove();
    const floatContainer = document.getElementById('floating-lang-container');
    if (floatContainer) floatContainer.remove();

    // Language toggle option MUST ONLY appear on the Home page (index.html)!
    if (!this.isHomePage()) {
      return;
    }

    const lang = this.getLanguage();
    const pill = document.createElement('div');
    pill.className = 'lang-switch-pill';
    pill.title = lang === 'bn' ? 'ভাষা পরিবর্তন (বাংলা / English)' : 'Switch Language (Bangla / English)';
    pill.innerHTML = `
      <button type="button" class="lang-btn lang-btn-bn ${lang === 'bn' ? 'active' : ''}">বাংলা</button>
      <button type="button" class="lang-btn lang-btn-en ${lang === 'en' ? 'active' : ''}">English</button>
    `;

    const bnBtn = pill.querySelector('.lang-btn-bn');
    const enBtn = pill.querySelector('.lang-btn-en');
    if (bnBtn) bnBtn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); window.UI.setPortalLanguage('bn'); };
    if (enBtn) enBtn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); window.UI.setPortalLanguage('en'); };

    // On Home page, mount cleanly inside .landing-nav-actions
    const landingNav = document.querySelector('.landing-nav-actions');
    if (landingNav) {
      landingNav.insertBefore(pill, landingNav.firstChild);
    } else {
      const header = document.querySelector('.landing-header') || document.body;
      header.appendChild(pill);
    }
  },

  applyPortalTranslations() {
    this._initDict();
    const lang = this.getLanguage();
    document.documentElement.lang = lang;

    // 1. Elements with explicit data-bn and data-en
    document.querySelectorAll('[data-bn][data-en]').forEach(el => {
      const txt = el.getAttribute(`data-${lang}`);
      if (txt) {
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          el.placeholder = txt;
        } else {
          el.innerHTML = txt;
        }
      }
    });

    // 2. Global dictionary translations for elements without explicit data attributes
    const candidates = document.querySelectorAll(
      'h1, h2, h3, h4, h5, h6, p, label, a, button, span, th, td, option, .card-title, .card-subtitle, .page-heading, .brand-sub'
    );
    candidates.forEach(el => {
      if (el.hasAttribute('data-bn') || el.closest('.lang-switch-pill')) return;

      let bVal = el.getAttribute('data-dict-bn');
      let eVal = el.getAttribute('data-dict-en');

      if (!bVal && !eVal) {
        const raw = el.innerHTML.trim();
        if (this.dictionary.bnToEn[raw]) {
          bVal = raw;
          eVal = this.dictionary.bnToEn[raw];
        } else if (this.dictionary.enToBn[raw]) {
          eVal = raw;
          bVal = this.dictionary.enToBn[raw];
        } else if (el.children.length === 0) {
          const txt = el.textContent.trim();
          if (this.dictionary.bnToEn[txt]) {
            bVal = txt;
            eVal = this.dictionary.bnToEn[txt];
          } else if (this.dictionary.enToBn[txt]) {
            eVal = txt;
            bVal = this.dictionary.enToBn[txt];
          }
        }

        if (bVal && eVal) {
          el.setAttribute('data-dict-bn', bVal);
          el.setAttribute('data-dict-en', eVal);
        }
      }

      if (bVal && eVal) {
        el.innerHTML = lang === 'en' ? eVal : bVal;
      }
    });

    // Also translate input/textarea placeholders
    document.querySelectorAll('input[placeholder], textarea[placeholder]').forEach(input => {
      if (input.hasAttribute('data-bn')) return;
      let bVal = input.getAttribute('data-dict-bn');
      let eVal = input.getAttribute('data-dict-en');

      if (!bVal && !eVal) {
        const ph = input.getAttribute('placeholder').trim();
        if (this.dictionary.bnToEn[ph]) {
          bVal = ph;
          eVal = this.dictionary.bnToEn[ph];
        } else if (this.dictionary.enToBn[ph]) {
          eVal = ph;
          bVal = this.dictionary.enToBn[ph];
        }
        if (bVal && eVal) {
          input.setAttribute('data-dict-bn', bVal);
          input.setAttribute('data-dict-en', eVal);
        }
      }

      if (bVal && eVal) {
        input.setAttribute('placeholder', lang === 'en' ? eVal : bVal);
      }
    });
  },

    /**
   * Universal Refresh Handler with visual spinning feedback and auto-retranslation
   */
  async handleRefresh(btn, loaderFn) {
    const isBn = this.getLanguage() === 'bn';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span style="display:inline-block; animation:spin 1s linear infinite;">🔄</span> ' + (isBn ? 'রিফ্রেশ হচ্ছে...' : 'Refreshing...');
    }
    try {
      if (typeof loaderFn === 'function') {
        await loaderFn();
      }
      this.applyPortalTranslations();
      if (typeof window.showToast === 'function') {
        window.showToast(isBn ? '✅ তথ্য সফলভাবে রিফ্রেশ হয়েছে' : '✅ Data refreshed successfully', 'info');
      }
    } catch (err) {
      console.error('Refresh error:', err);
      if (typeof window.showToast === 'function') {
        window.showToast(isBn ? 'রিফ্রেশ ব্যর্থ হয়েছে' : 'Refresh failed', 'error');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = btn.getAttribute('data-' + (isBn ? 'bn' : 'en')) || (isBn ? '🔄 রিফ্রেশ' : '🔄 Refresh');
      }
    }
  },

  /**
   * Renders Customer Sidebar into container with id="app-sidebar"
   */
  renderCustomerSidebar(activePage = '') {
    this.currentSidebarType = 'customer';
    this.activeSidebarPage = activePage;
    const lang = this.getLanguage();
    const user = window.Auth.getUser() || {};
    const sidebar = document.getElementById('app-sidebar');
    if (!sidebar) return;

    const isBn = lang === 'bn';

    sidebar.className = 'sidebar';
    sidebar.innerHTML = `
      <div class="sidebar-header">
        <div class="brand-icon">SB</div>
        <div>
          <span class="brand-text">Smart Banking</span>
          <span class="brand-sub">${isBn ? 'গ্রাহক পোর্টাল' : 'Customer Portal'}</span>
        </div>
      </div>
      <div class="sidebar-nav">
        <span class="nav-section-title">${isBn ? 'ব্যাংকিং ও লেনদেন' : 'Banking & Transfers'}</span>
        <a href="/customer/dashboard.html" class="nav-item ${activePage === 'dashboard' ? 'active' : ''}">
          <span>📊</span> ${isBn ? 'ড্যাশবোর্ড' : 'Dashboard'}
        </a>
        <a href="/customer/deposit.html" class="nav-item ${activePage === 'deposit' ? 'active' : ''}">
          <span>📥</span> ${isBn ? 'টাকা ডিপোজিট' : 'Deposit Money'}
        </a>
        <a href="/customer/withdraw.html" class="nav-item ${activePage === 'withdraw' ? 'active' : ''}">
          <span>💵</span> ${isBn ? 'টাকা উত্তোলন' : 'Withdraw Money'}
        </a>
        <a href="/customer/transfer.html" class="nav-item ${activePage === 'transfer' ? 'active' : ''}">
          <span>📤</span> ${isBn ? 'ফান্ড ট্রান্সফার' : 'Fund Transfer'}
        </a>
        <a href="/other-bank-portal.html" target="_blank" rel="noopener" class="nav-item">
          <span>🏛️</span> ${isBn ? 'অন্যান্য ব্যাংক (Demo Portal)' : 'Other Bank Portal (Demo)'}
        </a>
        <a href="/ecommerce.html" target="_blank" rel="noopener" class="nav-item">
          <span>🛍️</span> ${isBn ? 'ডেমো ই-কমার্স স্টোর (Shop)' : 'Demo E-Commerce Store'}
        </a>
        <a href="/customer/kyc.html" class="nav-item ${activePage === 'kyc' ? 'active' : ''}">
          <span>🪪</span> ${isBn ? 'আমার কেওয়াইসি' : 'My KYC & Docs'}
        </a>

        <span class="nav-section-title">${isBn ? 'সেবা ও আবেদনসমূহ' : 'Services & Requests'}</span>
        <a href="/customer/services.html" class="nav-item ${activePage === 'services' ? 'active' : ''}">
          <span>🏦</span> ${isBn ? 'ব্যাংকিং সেবাসমূহ' : 'Banking Services'}
        </a>
        <a href="/customer/service-request.html" class="nav-item ${activePage === 'new-request' ? 'active' : ''}">
          <span>📝</span> ${isBn ? 'নতুন সেবার আবেদন' : 'New Service Request'}
        </a>
        <a href="/customer/requests.html" class="nav-item ${activePage === 'requests' ? 'active' : ''}">
          <span>📋</span> ${isBn ? 'আমার আবেদনসমূহ' : 'My Requests'}
        </a>
        <a href="/customer/account-closure.html" class="nav-item ${activePage === 'account-closure' ? 'active' : ''}">
          <span>🗂️</span> ${isBn ? 'অ্যাকাউন্ট ক্লোজার' : 'Account Closure'}
        </a>
        
        <span class="nav-section-title">${isBn ? 'সহায়তা ও প্রোফাইল' : 'Support & Profile'}</span>
        <a href="/customer/notifications.html" class="nav-item ${activePage === 'notifications' ? 'active' : ''}">
          <span>🔔</span> ${isBn ? 'নোটিফিকেশন' : 'Notifications'}
          <span class="nav-badge" id="sidebar-unread-badge" style="display:none;">0</span>
        </a>
        <a href="/customer/complaints.html" class="nav-item ${activePage === 'complaints' ? 'active' : ''}">
          <span>💬</span> ${isBn ? 'অভিযোগ ও সহায়তা' : 'Complaints / Support'}
        </a>
        <a href="/customer/profile.html" class="nav-item ${activePage === 'profile' ? 'active' : ''}">
          <span>👤</span> ${isBn ? 'আমার প্রোফাইল' : 'My Profile'}
        </a>
      </div>
      <div class="sidebar-footer">
        <div class="user-mini-profile">
          <div class="user-avatar">${(user.full_name || 'C')[0].toUpperCase()}</div>
          <div class="user-info-text">
            <div class="user-name">${user.full_name || (isBn ? 'গ্রাহক' : 'Customer')}</div>
            <div class="user-role-badge">${user.customer_reference || (isBn ? 'গ্রাহক' : 'Customer')}</div>
          </div>
        </div>
        <button onclick="window.Auth.logout()" class="btn btn-secondary btn-sm" title="${isBn ? 'লগআউট' : 'Log Out'}" style="padding: 6px 10px;">
          🚪
        </button>
      </div>
    `;

    this.updateNotificationBadge();
    this.initFloatingAIAssistant();
    this.mountLanguageSwitcher();
    this.applyPortalTranslations();
  },

  /**
   * Renders Admin Sidebar into container with id="app-sidebar"
   */
  renderAdminSidebar(activePage = '') {
    this.currentSidebarType = 'admin';
    this.activeSidebarPage = activePage;
    const lang = this.getLanguage();
    const user = window.Auth.getUser() || {};
    const sidebar = document.getElementById('app-sidebar');
    if (!sidebar) return;

    const isBn = lang === 'bn';

    sidebar.className = 'sidebar';
    sidebar.innerHTML = `
      <div class="sidebar-header">
        <div class="brand-icon" style="background: linear-gradient(135deg, #0ea5e9, #0284c7);">SB</div>
        <div>
          <span class="brand-text">Smart Banking</span>
          <span class="brand-sub">${isBn ? 'অ্যাডমিন অপারেশনস' : 'Admin Operations'}</span>
        </div>
      </div>
      <div class="sidebar-nav">
        <span class="nav-section-title">${isBn ? 'ভেরিফিকেশন ও অপারেশনস' : 'Verification & Operations'}</span>
        <a href="/admin/admin-dashboard.html" class="nav-item ${activePage === 'dashboard' ? 'active' : ''}">
          <span>📈</span> ${isBn ? 'অ্যাডমিন ড্যাশবোর্ড' : 'Admin Dashboard'}
        </a>
        <a href="/admin/admin-kyc.html" class="nav-item ${activePage === 'kyc' ? 'active' : ''}">
          <span>🪪</span> ${isBn ? 'কেওয়াইসি ভেরিফিকেশন' : 'KYC Verifications'}
        </a>
        <a href="/admin/admin-deposits.html" class="nav-item ${activePage === 'deposits' ? 'active' : ''}">
          <span>💵</span> ${isBn ? 'ডিপোজিট ভেরিফিকেশন' : 'Deposit Verifications'}
        </a>
        <a href="/admin/admin-withdrawals.html" class="nav-item ${activePage === 'withdrawals' ? 'active' : ''}">
          <span>🏧</span> ${isBn ? 'ক্যাশ উত্তোলন ভেরিফিকেশন' : 'Cash Withdrawals'}
        </a>
        <a href="/admin/admin-account-closure.html" class="nav-item ${activePage === 'account-closure' ? 'active' : ''}">
          <span>🗂️</span> ${isBn ? 'অ্যাকাউন্ট ক্লোজার রিভিউ' : 'Account Closure Queue'}
        </a>
        <a href="/admin/admin-requests.html" class="nav-item ${activePage === 'requests' ? 'active' : ''}">
          <span>📑</span> ${isBn ? 'সার্ভিস আবেদন রিভিউ' : 'Request Review Queue'}
        </a>
        <a href="/admin/admin-cards-cheques.html" class="nav-item ${activePage === 'cards-cheques' ? 'active' : ''}">
          <span>🃏</span> ${isBn ? 'কার্ড ও চেকবই ডেস্ক' : 'Cards & Cheque Books'}
        </a>
        <a href="/admin/admin-customers.html" class="nav-item ${activePage === 'customers' ? 'active' : ''}">
          <span>👥</span> ${isBn ? 'গ্রাহক ডিরেক্টরি' : 'Customer Directory'}
        </a>
        <a href="/admin/admin-services.html" class="nav-item ${activePage === 'services' ? 'active' : ''}">
          <span>⚙️</span> ${isBn ? 'সেবা ক্যাটালগ' : 'Service Catalog'}
        </a>

        <span class="nav-section-title">${isBn ? 'পর্যবেক্ষণ ও নিরাপত্তা' : 'Oversight & Monitoring'}</span>
        <a href="/admin/admin-complaints.html" class="nav-item ${activePage === 'complaints' ? 'active' : ''}">
          <span>⚠️</span> ${isBn ? 'অভিযোগ ডেস্ক' : 'Complaints Desk'}
        </a>
        <a href="/admin/admin-transactions.html" class="nav-item ${activePage === 'transactions' ? 'active' : ''}">
          <span>💳</span> ${isBn ? 'লাইভ লেনদেন' : 'Live Transactions'}
        </a>
        <a href="/admin/admin-reports.html" class="nav-item ${activePage === 'reports' ? 'active' : ''}">
          <span>📊</span> ${isBn ? 'রিপোর্টস ও অ্যানালিটিক্স' : 'Analytics & Reports'}
        </a>
        <a href="/admin/admin-audit-logs.html" class="nav-item ${activePage === 'audit' ? 'active' : ''}">
          <span>🛡️</span> ${isBn ? 'নিরাপত্তা ও অডিট লগ' : 'Security & Audit Logs'}
        </a>
        <a href="javascript:void(0)" onclick="window.openChangePasswordModal()" class="nav-item">
          <span>🔐</span> ${isBn ? 'পাসওয়ার্ড পরিবর্তন' : 'Change Password'}
        </a>

        <div style="margin-top:12px; padding-top:10px; border-top:1px dashed #cbd5e1;">
          <a href="javascript:void(0)" onclick="window.confirmPurgeTestData()" class="nav-item" style="color:#ef4444; font-weight:700;">
            <span>🗑️</span> ${isBn ? 'টেস্ট ডেটা রিসেট' : 'Purge Test Data'}
          </a>
        </div>
      </div>
      <div class="sidebar-footer">
        <div class="user-mini-profile">
          <div class="user-avatar" style="background:#0284c7;">A</div>
          <div class="user-info-text">
            <div class="user-name">${user.full_name || 'Admin'}</div>
            <div class="user-role-badge">${isBn ? 'অ্যাডমিন ওয়ার্কস্পেস' : 'Admin Workspace'}</div>
          </div>
        </div>
        <button onclick="window.Auth.logout()" class="btn btn-secondary btn-sm" title="${isBn ? 'লগআউট' : 'Log Out'}" style="padding: 6px 10px;">
          🚪
        </button>
      </div>
    `;

    this.initFloatingAIAssistant();
    this.mountLanguageSwitcher();
    this.applyPortalTranslations();
  },

  confirmPurgeTestData: async function() {
    const isBn = window.UI ? window.UI.getLanguage() === 'bn' : false;
    const promptMsg = isBn 
      ? '⚠️ জরুরি সতর্কবার্তা!\n\nএটি সমস্ত টেস্ট গ্রাহক (Customers), ট্রানজ্যাকশন, ডিপোজিট, উইথড্রয়াল, সার্ভিস রিকোয়েস্ট ও কেওয়াইসি ডকুমেন্ট স্থায়ীভাবে মুছে ফেলবে।\n\nঅ্যাডমিন অ্যাকাউন্ট ও সার্ভিস ক্যাটালগ অক্ষুণ্ণ থাকবে।\n\nআপনি কি নিশ্চিত? নিশ্চিত করতে "RESET" টাইপ করুন:'
      : '⚠️ Critical Warning!\n\nThis will permanently delete all test customers, transactions, deposits, withdrawals, service requests, and KYC documents.\n\nAdmin accounts and the service catalog will be preserved.\n\nType "RESET" to confirm:';

    const confirmation = prompt(promptMsg);
    if (!confirmation || confirmation.trim().toUpperCase() !== 'RESET') {
      if (confirmation !== null) {
        window.showToast(isBn ? 'সঠিক কোড ("RESET") টাইপ না করায় অপারেশন বাতিল হয়েছে।' : 'Operation canceled: "RESET" was not entered.', 'info');
      }
      return;
    }

    try {
      window.showToast(isBn ? '⏳ টেস্ট ডেটা মোছা হচ্ছে, অপেক্ষা করুন...' : '⏳ Purging all test data...', 'info');
      const res = await window.api.post('/api/admin/system/reset-data');
      alert(res.message || (isBn ? '✅ সকল টেস্ট ডেটা সফলভাবে ডিলিট করা হয়েছে!' : '✅ All test data has been successfully purged!'));
      window.location.reload();
    } catch (err) {
      window.showToast(err.message || (isBn ? 'ডেটা রিসেট করতে সমস্যা হয়েছে।' : 'Failed to reset test data.'), 'error');
    }
  },

  async updateNotificationBadge() {
    try {
      if (!window.Auth.isLoggedIn()) return;
      const res = await window.api.get('/api/notifications', { limit: 1 });
      const count = res.unreadCount || 0;

      const sidebarBadge = document.getElementById('sidebar-unread-badge');
      if (sidebarBadge) {
        if (count > 0) {
          sidebarBadge.innerText = count;
          sidebarBadge.style.display = 'inline-block';
        } else {
          sidebarBadge.style.display = 'none';
        }
      }

      const topDot = document.getElementById('top-notification-dot');
      if (topDot) {
        topDot.style.display = count > 0 ? 'block' : 'none';
      }
    } catch (e) {}
  },

  aiLang: localStorage.getItem('smartbank_ai_lang') || localStorage.getItem('smartbank_portal_lang') || 'bn',

  /**
   * Initializes the Floating AI Assistant at the Bottom-Right Corner
   */
  initFloatingAIAssistant() {
    if (document.getElementById('floatingAIWidget')) return;

    const user = window.Auth.getUser() || {};
    const firstName = (user.full_name || 'there').split(' ')[0];

    const widget = document.createElement('div');
    widget.id = 'floatingAIWidget';
    widget.innerHTML = `
      <!-- Floating Bottom-Right AI Button -->
      <button id="aiToggleBtn" class="ai-floating-btn" title="Smart Banking AI Assistant / এআই সহকারী">
        <span style="font-size:1.2rem;">🤖</span>
        <span>AI Assistant</span>
      </button>

      <!-- Popup AI Chat Window -->
      <div id="aiChatWindow" class="ai-chat-window">
        <div class="ai-chat-header">
          <div class="ai-chat-title">
            <span>✨</span>
            <span id="aiHeaderTitle">Smart Banking AI</span>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <!-- Language Switcher Toggle -->
            <div class="ai-lang-toggle" id="aiLangToggle" title="Language / ভাষা পরিবর্তন">
              <button type="button" class="ai-lang-btn ${this.aiLang === 'en' ? 'active' : ''}" data-lang="en">EN</button>
              <button type="button" class="ai-lang-btn ${this.aiLang === 'bn' ? 'active' : ''}" data-lang="bn">বাংলা</button>
            </div>
            <button id="aiCloseBtn" class="ai-chat-close" title="Close">&times;</button>
          </div>
        </div>

        <div id="aiChatBody" class="ai-chat-body">
          <!-- Populated by renderAIWelcomeMessage() -->
        </div>

        <form id="aiChatForm" class="ai-chat-footer">
          <input type="text" id="aiInputText" placeholder="ব্যাংকিং সংক্রান্ত প্রশ্ন বাংলায় লিখুন..." autocomplete="off">
          <button type="submit" id="aiSendBtn" title="Send / পাঠান">➤</button>
        </form>
      </div>
    `;

    document.body.appendChild(widget);

    // Render initial welcome message based on saved language
    this.renderAIWelcomeMessage(firstName);

    const toggleBtn = document.getElementById('aiToggleBtn');
    const closeBtn = document.getElementById('aiCloseBtn');
    const chatWindow = document.getElementById('aiChatWindow');
    const chatForm = document.getElementById('aiChatForm');
    const input = document.getElementById('aiInputText');
    const langBtns = widget.querySelectorAll('.ai-lang-btn');

    toggleBtn.addEventListener('click', () => {
      chatWindow.classList.toggle('open');
      if (chatWindow.classList.contains('open')) {
        input.focus();
      }
    });

    closeBtn.addEventListener('click', () => {
      chatWindow.classList.remove('open');
    });

    langBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const selectedLang = btn.dataset.lang;
        this.setAILanguage(selectedLang, firstName);
      });
    });

    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      this.sendAIMessage(text);
      input.value = '';
    });
  },

  setAILanguage(lang, firstName) {
    this.aiLang = lang;
    this.chatHistory = [];
    localStorage.setItem('smartbank_ai_lang', lang);

    const widget = document.getElementById('floatingAIWidget');
    if (!widget) return;

    widget.querySelectorAll('.ai-lang-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.lang === lang);
    });

    const user = window.Auth.getUser() || {};
    const name = firstName || (user.full_name || 'there').split(' ')[0];
    this.renderAIWelcomeMessage(name);
  },

  renderAIWelcomeMessage(firstName) {
    this.chatHistory = [];
    const chatBody = document.getElementById('aiChatBody');
    const input = document.getElementById('aiInputText');
    const headerTitle = document.getElementById('aiHeaderTitle');
    if (!chatBody) return;

    if (this.aiLang === 'bn') {
      if (headerTitle) headerTitle.innerText = 'স্মার্ট ব্যাংকিং এআই';
      if (input) input.placeholder = 'ব্যাংকিং সংক্রান্ত প্রশ্ন বাংলায় লিখুন...';

      chatBody.innerHTML = `
        <div class="ai-msg bot">
          <strong>Smart Banking PLC এআই ব্যাংকিং সহকারী</strong>।<br>
          ছোট বা বিস্তারিত যেকোনো প্রশ্ন লিখুন (সেবা, সুবিধা, লোন, FDR, DPS, কার্ড বা ট্রান্সফার) অথবা অপশন বেছে নিন:
          <div class="ai-prompt-chips">
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('overview')">📋 সকল সেবা ও সুবিধা</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('account')">🏦 অ্যাকাউন্ট খোলা</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('card')">💳 কার্ড, পিন ও ই-কমার্স</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('cheque')">📑 চেকবই</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('loan')">💰 লোন</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('fdrdps')">📈 FDR ও DPS</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('block')">🚨 কার্ড ব্লক</span>
          </div>
        </div>
      `;
    } else {
      if (headerTitle) headerTitle.innerText = 'Smart Banking AI';
      if (input) input.placeholder = 'Ask any short or detailed banking question...';

      chatBody.innerHTML = `
        <div class="ai-msg bot">
          <strong>Smart Banking PLC AI Banking Assistant</strong>.<br>
          Ask any short or detailed question (services, facilities, loans, FDR, DPS, cards, transfers) or pick an option:
          <div class="ai-prompt-chips">
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('overview')">📋 All Services &amp; Facilities</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('account')">🏦 Open Account</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('card')">💳 Card, PIN &amp; E-Shop</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('cheque')">📑 Cheque Book</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('loan')">💰 Loans</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('fdrdps')">📈 FDR &amp; DPS</span>
            <span class="ai-chip" onclick="UI.sendQuickAIQuestion('block')">🚨 Block Card</span>
          </div>
        </div>
      `;
    }
  },

  formatAIMarkdown(rawText) {
    const inlineFmt = (s) => this.escapeHtml(s)
      .replace(/`([^`]+)`/g, '<code class="ai-md-code">$1</code>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');

    const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // Markdown Table
      if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|[\s:-]+\|/.test(lines[i + 1].trim())) {
        const parseRow = (r) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
        const headers = parseRow(trimmed);
        i += 2;
        let tableHtml = '<div class="ai-md-table-wrap"><table class="ai-md-table"><thead><tr>' +
          headers.map(h => `<th>${inlineFmt(h)}</th>`).join('') +
          '</tr></thead><tbody>';
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          const cols = parseRow(lines[i]);
          tableHtml += '<tr>' + cols.map(c => `<td>${inlineFmt(c)}</td>`).join('') + '</tr>';
          i++;
        }
        tableHtml += '</tbody></table></div>';
        html.push(tableHtml);
        continue;
      }

      // Headings (#, ##, ###)
      const headMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
      if (headMatch) {
        html.push(`<div class="ai-md-heading">${inlineFmt(headMatch[1])}</div>`);
        i++;
        continue;
      }

      // Unordered List (- or *)
      if (/^[-*•]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(`<li>${inlineFmt(lines[i].trim().replace(/^[-*•]\s+/, ''))}</li>`);
          i++;
        }
        html.push(`<ul class="ai-md-list">${items.join('')}</ul>`);
        continue;
      }

      // Ordered List (1. 2. ...)
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(`<li>${inlineFmt(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
          i++;
        }
        html.push(`<ol class="ai-md-list">${items.join('')}</ol>`);
        continue;
      }

      if (trimmed === '---' || trimmed === '***') {
        html.push('<hr style="border:none;border-top:1px solid #e2e8f0;margin:6px 0;">');
        i++;
        continue;
      }

      if (trimmed === '') {
        html.push('<div style="height:6px;"></div>');
        i++;
        continue;
      }

      html.push(`<div>${inlineFmt(line)}</div>`);
      i++;
    }

    return html.join('');
  },

  sendQuickAIQuestion(topicKey) {
    // Exact Bangladesh Banking Guidelines customized for Smart Banking PLC
    const guides = {
      overview: {
        queryBn: 'এই পোর্টালে কী কী সেবা, ডিজিটাল সুবিধা, লোন, FDR ও DPS আছে?',
        queryEn: 'What banking services, digital facilities, Loans, FDR & DPS are available here?',
        bn: `📋 <strong>Smart Banking PLC — পোর্টালের সকল সেবা ও সুবিধা</strong><br><br>
1. <strong>ডিজিটাল লেনদেন:</strong> ডিপোজিট (৳১০০+ — Bank, bKash, Nagad, Rocket, CDM), চেক উত্তোলন ও প্রিন্ট রসিদ, ফ্রি P2P ট্রান্সফার, এবং <strong>৬টি পার্টনার ব্যাংকে ইন্টার-ব্যাংক</strong> (BEFTN ফ্রি / NPSB ৳১০ / RTGS ৳১০০ + <code>/other-bank-portal.html</code>)।<br>
2. <strong>ডেবিট কার্ড ও ই-কমার্স:</strong> স্টার্টার কিট ফ্রি (১০ পাতার চেকবই + ৫-বছর কার্ড), Email OTP-তে PIN সেট ও Recovery PIN, রি-ইস্যু (৳৩৪৫) ও ৫-বছর রিনিউয়ালে <strong>নতুন কার্ড নম্বর ও নতুন CVC</strong>, বার্ষিক ফি ৳৬৯০/বছর, এবং <code>/ecommerce.html</code> শপিং।<br>
3. <strong>সার্ভিস রিকোয়েস্ট ও ক্লোজার:</strong> ১৬টি অনলাইন সেবা (Savings/Current/Retail/50+, তথ্য/নমিনি আপডেট, কার্ড/চেকবই, লোন ইনকোয়ারি, KYC, ইন্টারনেট/মোবাইল ব্যাংকিং) ও অ্যাকাউন্ট ক্লোজার/Reopen।<br>
4. <strong>লোন (বয়স ২২–৬৫):</strong> রিটেইল ও ৬টি CMSME লোন স্কিম (স্মার্ট সহজ, সম্ভাবনা, সম্পদ, ইমারত, আঁচল ঋণ, চলতি)।<br>
5. <strong>FDR ও DPS:</strong> DPS মাসিক ৳৫০০ থেকে (১–১০ বছর), FDR ন্যূনতম ৳১০,০০০ (৮০–৯০% লোন সুবিধা); ক্লোজিং ফি ৳০।<br><br>
<a href="/customer/services.html" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:4px; color:#fff; text-decoration:none;">🏦 সকল সেবা দেখুন</a>`,
        en: `📋 <strong>Smart Banking PLC — Complete Services &amp; Facilities</strong><br><br>
1. <strong>Deposits, Withdrawals &amp; Transfers:</strong> Deposits from BDT 100 (Bank/bKash/Nagad/Rocket/CDM), Cheque Withdrawals + official receipt, Free Same-Bank P2P transfers, and <strong>Inter-Bank to 6 Partner Banks</strong> (BEFTN Free / NPSB BDT 10 / RTGS BDT 100 + <code>/other-bank-portal.html</code>).<br>
2. <strong>Debit Cards &amp; E-Commerce:</strong> Free Starter Kit (10-leaf Cheque + 5-Yr Card), Email OTP Card PIN &amp; Recovery PIN, brand-new Card Number &amp; CVC on Re-issue (BDT 345) &amp; 5-Year Renewal, Yearly Fee BDT 690/yr, plus <code>/ecommerce.html</code> checkout.<br>
3. <strong>Service Requests &amp; AI:</strong> 16 catalog services, Account Closure &amp; Reopen, AI Document Validation, Bilingual Chat, Complaints Desk, and Admin 2FA Audit Logs.<br>
4. <strong>Loans (Age 22-65):</strong> Retail &amp; 6 CMSME schemes.<br>
5. <strong>FDR &amp; DPS:</strong> DPS from BDT 500/mo (1-10 yrs), FDR from BDT 10,000 (up to 90% loan); BDT 0 closure.<br><br>
<a href="/customer/services.html" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:4px; color:#fff; text-decoration:none;">🏦 Explore Services</a>`
      },
      fdrdps: {
        queryBn: 'FDR ও DPS সঞ্চয় স্কিমের নিয়ম ও সুবিধা কী কী?',
        queryEn: 'What are the rules and benefits of FDR & DPS deposit schemes?',
        bn: `📈 <strong>Smart Banking PLC — FDR ও DPS সুবিধা</strong><br><br>
• <strong>ডিপিএস (DPS):</strong> মাসিক সর্বনিম্ন <strong>৳৫০০</strong> কিস্তিতে <strong>১ থেকে ১০ বছর</strong> মেয়াদী সঞ্চয়; মেয়াদ শেষে চক্রবৃদ্ধি মুনাফা ও ক্লোজিং ফি <strong>৳০</strong>।<br>
• <strong>এফডিআর (FDR):</strong> এককালীন ন্যূনতম <strong>৳১০,০০০</strong> জমায় <strong>১ মাস–১+ বছর</strong> মেয়াদ; মাসিক/ত্রৈমাসিক বা মেয়াদান্তে মুনাফা এবং বিপরীতে <strong>৮০%–৯০% লোন/SOD</strong> সুবিধা (ক্লোজিং ফি <strong>৳০</strong>)।<br><br>
<a href="/customer/service-request.html" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:4px; color:#fff; text-decoration:none;">📝 অনলাইনে আবেদন/তথ্য নিন</a>`,
        en: `📈 <strong>Smart Banking PLC — FDR &amp; DPS Schemes</strong><br><br>
• <strong>DPS:</strong> Monthly installments starting from <strong>BDT 500/month</strong> across <strong>1-10 years</strong>; compounded maturity return &amp; <strong>BDT 0</strong> closure fee.<br>
• <strong>FDR:</strong> One-time lump sum starting from <strong>BDT 10,000</strong> (<strong>1 month-1+ yr</strong>) with monthly/quarterly/maturity profit payout and up to <strong>80%-90% Loan-against-FDR</strong> (<strong>BDT 0</strong> closure fee).<br><br>
<a href="/customer/service-request.html" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:4px; color:#fff; text-decoration:none;">📝 Inquire / Apply</a>`
      },
      account: {
        queryBn: 'সেভিংস অ্যাকাউন্ট খোলার নিয়ম ও প্রয়োজনীয় ডকুমেন্টস কী কী?',
        queryEn: 'What are the rules and required documents to open a Savings Account?',
        bn: `🏦 <strong>Smart Banking PLC — অ্যাকাউন্ট খোলার নিয়মাবলী (Account Opening)</strong><br><br>
📄 <strong>প্রয়োজনীয় কাগজপত্র:</strong><br>
1. জাতীয় পরিচয়পত্র (NID) অথবা পাসপোর্ট / জন্মনিবন্ধন।<br>
2. আবেদনকারীর ২ কপি পাসপোর্ট সাইজ রঙিন ছবি।<br>
3. নমিনির NID / জন্মনিবন্ধন / পাসপোর্ট ও ১ কপি ছবি।<br>
4. বর্তমান ঠিকানার প্রমাণ (বিদ্যুৎ / গ্যাস / পানির বিল - সর্বোচ্চ ৩ মাসের)।<br>
5. <strong>পেশা ও আয়ের প্রমাণ:</strong><br>
&nbsp;&nbsp;• চাকরিজীবী: Salary Certificate / Pay Slip / Job ID।<br>
&nbsp;&nbsp;• ব্যবসায়ী: Trade License।<br>
&nbsp;&nbsp;• স্বনির্ভর (Self-employed): Professional Certificate।<br>
6. প্রযোজ্য ক্ষেত্রে e-TIN / Tax Return Submission Proof।<br>
7. পূরণ করা Account Opening Form।<br><br>
🔄 <strong>ধাপে ধাপে আবেদন প্রক্রিয়া:</strong><br>
1. অ্যাকাউন্টের ধরন (Smart Savings / Current) নির্বাচন করুন।<br>
2. পোর্টালে <strong>"New Service Request"</strong> > <strong>"Account Opening Request"</strong> এ যান।<br>
3. প্রয়োজনীয় কাগজপত্র প্রস্তুত করুন ও নমিনির তথ্য দিন।<br>
4. অনলাইনে আবেদন জমা দিন (অথবা নিকটস্থ Smart Banking শাখায় দিন)।<br>
5. ব্যাংকের KYC ও এআই ডকুমেন্ট যাচাই শেষে অ্যাকাউন্ট সক্রিয় হবে।<br><br>
💡 <em>বিশেষ দ্রষ্টব্য: Smart Savings Account-এর প্রাথমিক জমা ৫০০ টাকা। ১৮ বছরের কম বয়সীদের ক্ষেত্রে অভিভাবকের মাধ্যমে হিসাব খুলতে হবে।</em><br><br>
<a href="/customer/service-request.html" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">📝 অনলাইনে আবেদন করুন</a>`,
        en: `🏦 <strong>Smart Banking PLC — Account Opening Guide</strong><br><br>
📄 <strong>Required Documents:</strong><br>
1. National ID (NID) / Passport / Birth Certificate.<br>
2. Applicant's 2 passport-size color photos.<br>
3. Nominee's NID / Passport and 1 color photo.<br>
4. Recent Utility Bill (Electricity / Gas / Water within 3 months).<br>
5. <strong>Income Proof:</strong> Salary Certificate/Pay Slip (Salaried), Trade License (Business), or Professional Certificate.<br><br>
🔄 <strong>Steps:</strong><br>
1. Choose Smart Savings (BDT 500 minimum initial deposit) or Current Account.<br>
2. Register at <strong>/register.html</strong> or open <strong>"New Service Request" &gt; "Account Opening Request"</strong>.<br>
3. Upload clear JPG/PNG/PDF documents (max 5MB) for AI &amp; KYC verification.<br><br>
<a href="/customer/service-request.html" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">📝 Apply Online</a>`
      },
      card: {
        queryBn: 'কার্ড সেবা, রি-ইস্যু, রিনিউয়াল, পিন ও ই-কমার্স নিয়ম কী?',
        queryEn: 'What are the Debit Card Re-issue, Renewal, PIN & Yearly Fee rules?',
        bn: `💳 <strong>Smart Banking PLC — ডেবিট কার্ড নিয়মাবলী (৫ বছর মেয়াদী)</strong><br><br>
🏦 <strong>নতুন কার্ড ও পিন (Email OTP):</strong> KYC অনুমোদনে ৫ বছর মেয়াদী ফ্রি ডেবিট কার্ড ইস্যু হয়। ডেলিভারির পর অ্যাক্টিভ করে নিবন্ধিত <strong>ইমেইলে ৬-ডিজিট OTP</strong> বসিয়ে ৪-ডিজিট <strong>PIN সেট</strong> করুন ও কেনাকাটা শুরু করুন। পিন ভুলে গেলে <strong>Recovery PIN (OTP)</strong> দিয়ে রিসেট করা যায়।<br><br>
🔄 <strong>হারানো / রি-ইস্যু (ফি: ৳৩৪৫):</strong> অ্যাকাউন্টে ৩৪৫ টাকা থাকলে আবেদন করা যাবে — <strong>কার্ড নম্বর ও CVC উভয়ই সম্পূর্ণ নতুন হবে</strong>।<br>
🔁 <strong>৫ বছর পর রিনিউয়াল:</strong> মেয়াদ শেষে নবায়ন করলেও <strong>নতুন ১৬-ডিজিট কার্ড নম্বর ও নতুন CVC</strong> সহ +৫ বছর মেয়াদ পাওয়া যাবে।<br>
💰 <strong>বার্ষিক চার্জ (৳৬৯০/বছর):</strong> ব্যালেন্স ৳৬৯০-এর কম হলে বাকি সব ব্যাংকিং সেবা স্বাভাবিক থাকবে, তবে ৳৬৯০ জমা হওয়া পর্যন্ত <strong>কার্ড কেনাকাটা বন্ধ</strong> থাকবে।<br>
🛍️ <strong>ই-কমার্স শপিং:</strong> <a href="/ecommerce.html" target="_blank" style="color:#0284c7; font-weight:700;">Demo E-Commerce Store</a>-এ <strong>Card PIN</strong> অথবা <strong>Email OTP</strong> দিয়ে পেমেন্ট করলে মূল ব্যালেন্স থেকে টাকা কাটবে ও ইমেইল রিসিট যাবে।<br><br>
<a href="/customer/service-request.html?code=CARD_REPLACE" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">💳 রি-ইস্যু / রিনিউ আবেদন</a>`,
        en: `💳 <strong>Smart Banking PLC — Debit Card Rules (5-Yr Validity)</strong><br><br>
🏦 <strong>Starter Card &amp; PIN (Email OTP):</strong> FREE 5-year Debit Card on KYC approval. Activate in Dashboard, request a <strong>6-digit Email OTP</strong> to set your 4-digit <strong>PIN</strong>, and start shopping! Forgot PIN? Use <strong>Recovery PIN (OTP)</strong> anytime.<br><br>
🔄 <strong>Re-issue / Lost (BDT 345):</strong> Requires BDT 345 balance — generates a <strong>brand-new Card Number AND new CVC</strong>.<br>
🔁 <strong>5-Year Renewal:</strong> Issues a <strong>brand-new Card Number AND new CVC</strong> with +5 yrs validity.<br>
💰 <strong>Yearly Fee (BDT 690/yr):</strong> If balance is below BDT 690, normal banking stays open, while <strong>Debit Card purchases are blocked</strong> until BDT 690 is deposited.<br>
🛍️ <strong>Online Shopping:</strong> Pay on <a href="/ecommerce.html" target="_blank" style="color:#0284c7; font-weight:700;">Demo E-Commerce Store</a> via <strong>Card PIN</strong> or <strong>Email OTP</strong>.<br><br>
<a href="/customer/service-request.html?code=CARD_REPLACE" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">💳 Card Re-issue / Renew</a>`
      },
      cheque: {
        queryBn: 'নতুন চেকবই নেওয়ার আবেদন কীভাবে করব?',
        queryEn: 'How do I request a new Cheque Book and what is the fee?',
        bn: `📑 <strong>Smart Banking PLC — চেকবই রিকোয়েস্ট</strong><br><br>
🏦 <strong>স্টার্টার চেকবই:</strong> নতুন অ্যাকাউন্টে KYC অনুমোদিত হলে <strong>১০ পাতার চেকবই</strong> বিনামূল্যে দেওয়া হয়।<br><br>
🔄 <strong>পাতা শেষ হলে অতিরিক্ত চেকবই (ফি: ৳৩৪৫):</strong><br>
1. <strong>"New Service Request" &gt; "Cheque Book Request"</strong> নির্বাচন করুন।<br>
2. অ্যাকাউন্ট ব্যালেন্সে কমপক্ষে <strong>৳৩৪৫</strong> (অথবা কার্ড রিপ্লেসমেন্টসহ একসাথে <strong>৳৬৯০</strong>) থাকতে হবে যা আবেদন জমার সময় কাটা হবে।<br>
3. ব্যাংক ব্রাঞ্চে আসলে এবং ডেলিভারি হলে ইমেইল নোটিশ পাঠানো হবে।<br><br>
<a href="/customer/service-request.html?code=CHEQUE_BOOK" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">📑 চেকবই রিকোয়েস্ট করুন</a>`,
        en: `📑 <strong>Smart Banking PLC — Cheque Book Request</strong><br><br>
🏦 <strong>Starter Book:</strong> New KYC-approved accounts receive a <strong>10-leaf starter Cheque Book FREE</strong>.<br><br>
🔄 <strong>Additional Cheque Book (Fee: BDT 345):</strong><br>
1. Submit <strong>"New Service Request" &gt; "Cheque Book Request"</strong>.<br>
2. Minimum balance of <strong>BDT 345</strong> (or <strong>BDT 690</strong> bundled with Card Replacement) is deducted upon submission.<br><br>
<a href="/customer/service-request.html?code=CHEQUE_BOOK" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">📑 Request Cheque Book</a>`
      },
      loan: {
        queryBn: 'লোন আবেদন ও প্রয়োজনীয় কাগজপত্র কী কী?',
        queryEn: 'How to apply for a Loan and what documents are required?',
        bn: `💰 <strong>Smart Banking PLC — লোন আবেদন নির্দেশিকা (Loan Application Guide)</strong><br><br>
🎯 <strong>প্রয়োজনীয় যোগ্যতা:</strong><br>
• Personal Loan-এর ক্ষেত্রে ন্যূনতম বয়স ২২–৬৫ বছর।<br>
• নিয়মিত আয়ের উৎস ও ব্যাংকের CIB শর্ত পূরণ করতে হবে।<br>
• একজন পার্সোনাল গ্যারান্টর (Personal Guarantor) থাকতে হবে।<br><br>
📄 <strong>প্রয়োজনীয় কাগজপত্র:</strong><br>
1. পূরণ করা Loan Application Form।<br>
2. আবেদনকারীর NID / Passport ও সাম্প্রতিক ছবি।<br>
3. Guarantor-এর NID ও ছবি।<br>
4. সর্বশেষ Utility Bill ও আয়ের প্রমাণ (Salary Certificate / Pay Slip)।<br>
5. সর্বশেষ ৬ মাসের Bank Statement।<br>
6. প্রযোজ্য ক্ষেত্রে e-TIN ও অফিস আইডি।<br><br>
🔄 <strong>ধাপে ধাপে আবেদন প্রক্রিয়া:</strong><br>
1. লোনের ধরন নির্বাচন করুন (Personal, Home, Auto, Education)।<br>
2. পোর্টালে <strong>"New Service Request"</strong> > <strong>"Loan Service Inquiry"</strong> এ যান।<br>
3. আয়ের তথ্য ও স্টেটমেন্ট আপলোড করুন।<br>
4. ব্যাংক কর্মকর্তা CIB ও ডকুমেন্ট যাচাই করে লোন এগ্রিমেন্ট ও ডিসবার্সমেন্ট সম্পন্ন করবেন।<br><br>
<a href="/customer/service-request.html" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">💰 লোনের আবেদন করুন</a>`,
        en: `💰 <strong>Smart Banking PLC — Loan Application Guide</strong><br><br>
🎯 <strong>Eligibility:</strong> Age 22-65, stable verifiable income, clean CIB (&le;60 days), and DBR within 55%-70%.<br><br>
📄 <strong>Documents:</strong> NID/Passport, photos, Guarantor NID &amp; photo, Utility Bill, Salary Certificate / Trade License, and 6-month Bank Statement (max 10MB).<br><br>
🔄 <strong>Steps:</strong> Go to <strong>"New Service Request" &gt; "Loan Service Inquiry"</strong>, upload required documents, and submit for officer verification.<br><br>
<a href="/customer/service-request.html" class="btn btn-primary btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">💰 Apply for Loan</a>`
      },
      block: {
        queryBn: 'আমার এটিএম কার্ড হারিয়ে গেছে, জরুরি ব্লক করব কীভাবে?',
        queryEn: 'My debit card is lost. How do I block or reactivate it urgently?',
        bn: `🚨 <strong>Smart Banking PLC — কার্ড হারানো / জরুরি ব্লক (Lost / Block Card)</strong><br><br>
⚠️ <strong>জরুরি করণীয়:</strong><br>
1. <strong>Customer Dashboard</strong> অথবা <strong>My Profile &gt; My Debit Card</strong> থেকে সাথে সাথে <strong>Block Card</strong> ক্লিক করে কার্ড ফ্রিজ করুন।<br>
2. <strong>ব্লক কার্ড পুনরায় অ্যাক্টিভ:</strong> ব্লক হওয়া কার্ড নিজে চালু করা যায় না — <strong>"New Service Request" &gt; "Blocked Card Activation Request"</strong>-এ কারণ লিখে সাবমিট করুন।<br>
3. স্থায়ীভাবে হারালে <strong>"Card Replacement Request"</strong> করুন (৳৩৪৫)।<br><br>
📞 <strong>২৪/৭ হেল্পলাইন:</strong> <strong>16218</strong> (+88 09610016218) | contactcenter@smartbank.com.bd<br><br>
<a href="/customer/complaints.html" class="btn btn-danger btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">⚠️ জরুরি অভিযোগ জমা দিন</a>`,
        en: `🚨 <strong>Smart Banking PLC — Urgent Card Block &amp; Reactivation</strong><br><br>
1. Open <strong>Dashboard</strong> or <strong>Profile &gt; My Debit Card</strong> and click <strong>Block Card</strong> immediately.<br>
2. <strong>Reactivate Blocked Card:</strong> Blocked cards cannot be self-activated — submit <strong>"New Service Request" &gt; "Blocked Card Activation Request"</strong> with comments.<br>
3. <strong>Replace Lost Card:</strong> Request <strong>"Card Replacement Request"</strong> (BDT 345).<br><br>
📞 <strong>24/7 Helpline:</strong> <strong>16218</strong> (+88 09610016218) | contactcenter@smartbank.com.bd<br><br>
<a href="/customer/complaints.html" class="btn btn-danger btn-sm" style="display:inline-block; margin-top:6px; color:#fff; text-decoration:none;">⚠️ File Urgent Ticket</a>`
      }
    };

    if (guides[topicKey]) {
      const g = guides[topicKey];
      const useEn = this.aiLang === 'en';
      const queryText = useEn ? g.queryEn : g.queryBn;
      const bodyHtml = useEn ? g.en : g.bn;

      if (!this.chatHistory) this.chatHistory = [];
      this.chatHistory.push({ role: 'user', content: queryText });
      this.chatHistory.push({ role: 'assistant', content: bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() });

      // Display immediate formatted card in chat body
      const chatBody = document.getElementById('aiChatBody');
      if (chatBody) {
        const userDiv = document.createElement('div');
        userDiv.className = 'ai-msg user';
        userDiv.innerText = queryText;
        chatBody.appendChild(userDiv);

        const botDiv = document.createElement('div');
        botDiv.className = 'ai-msg bot';
        botDiv.innerHTML = bodyHtml;
        chatBody.appendChild(botDiv);
        chatBody.scrollTop = chatBody.scrollHeight;
      }
      return;
    }

    this.sendAIMessage(topicKey);
  },

  async sendAIMessage(userText) {
    const chatBody = document.getElementById('aiChatBody');
    if (!chatBody) return;

    if (!this.chatHistory) this.chatHistory = [];

    // Append user message bubble
    const userDiv = document.createElement('div');
    userDiv.className = 'ai-msg user';
    userDiv.innerText = userText;
    chatBody.appendChild(userDiv);
    chatBody.scrollTop = chatBody.scrollHeight;

    // Append typing indicator
    const typingDiv = document.createElement('div');
    typingDiv.className = 'ai-msg bot';
    typingDiv.id = 'aiTypingBubble';
    typingDiv.innerHTML = this.aiLang === 'bn' ? '<em>উত্তর তৈরি হচ্ছে... 🤖</em>' : '<em>Thinking... 🤖</em>';
    chatBody.appendChild(typingDiv);
    chatBody.scrollTop = chatBody.scrollHeight;

    // Send history + current message
    const historyPayload = this.chatHistory.slice(-8);

    try {
      const res = await window.api.post('/api/ai/chat', {
        message: userText,
        conversationHistory: historyPayload,
        history: historyPayload,
        language: this.aiLang
      });

      typingDiv.remove();

      const replyText = res.reply || (this.aiLang === 'bn' ? 'আমি আপনার ব্যাংকিং সহায়তায় প্রস্তুত।' : 'I am ready to help with your banking inquiries.');

      // Record in local conversation history for multi-turn conversational flow
      this.chatHistory.push({ role: 'user', content: userText });
      this.chatHistory.push({ role: 'assistant', content: replyText });

      const botDiv = document.createElement('div');
      botDiv.className = 'ai-msg bot';
      botDiv.innerHTML = this.formatAIMarkdown(replyText);
      chatBody.appendChild(botDiv);
      chatBody.scrollTop = chatBody.scrollHeight;
    } catch (err) {
      typingDiv.innerHTML = `<span style="color:var(--danger);">${this.aiLang === 'bn' ? 'দুঃখিত, এআই সার্ভিসের সাথে সংযোগ করা যায়নি। আবার চেষ্টা করুন।' : 'Sorry, could not connect to AI service. Please try again.'}</span>`;
    }
  },

  /**
   * Shared handler for submitting Change Password requests
   */
  async submitPasswordChange({ currentPassword, newPassword, confirmPassword, submitBtn, resetFormEl, onSuccess }) {
    const isBn = this.getLanguage() === 'bn';

    if (!currentPassword || !newPassword) {
      window.showToast(isBn ? 'বর্তমান ও নতুন পাসওয়ার্ড উভয়ই লিখুন।' : 'Please enter both current and new password.', 'error');
      return false;
    }
    if (newPassword.length < 6) {
      window.showToast(isBn ? 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' : 'New password must be at least 6 characters long.', 'error');
      return false;
    }
    if (newPassword !== confirmPassword) {
      window.showToast(isBn ? 'নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।' : 'New password and confirm password do not match.', 'error');
      return false;
    }

    const origText = submitBtn ? submitBtn.innerHTML : '';
    try {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerText = isBn ? 'আপডেট হচ্ছে...' : 'Updating...';
      }
      const res = await window.api.post('/api/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword
      });
      window.showToast(res.message || (isBn ? '✅ পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে!' : '✅ Password changed successfully!'), 'success');
      if (resetFormEl) resetFormEl.reset();
      if (typeof onSuccess === 'function') onSuccess();
      return true;
    } catch (err) {
      window.showToast(err.message || (isBn ? 'পাসওয়ার্ড পরিবর্তন ব্যর্থ হয়েছে।' : 'Failed to change password.'), 'error');
      return false;
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origText;
      }
    }
  },

  /**
   * Opens reusable Change Password modal (used across Admin & Customer pages)
   */
  openChangePasswordModal() {
    const existing = document.getElementById('globalChangePasswordModal');
    if (existing) existing.remove();

    const isBn = this.getLanguage() === 'bn';
    const overlay = document.createElement('div');
    overlay.id = 'globalChangePasswordModal';
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:9999; display:flex; align-items:center; justify-content:center; padding:16px;';
    overlay.innerHTML = `
      <div style="background:#ffffff; border-radius:12px; width:100%; max-width:440px; box-shadow:0 20px 45px rgba(15,23,42,0.25); overflow:hidden;">
        <div style="padding:18px 22px; background:linear-gradient(135deg,#0284c7,#0369a1); color:#fff; display:flex; justify-content:space-between; align-items:center;">
          <h3 style="margin:0; font-size:1.05rem; font-weight:700;">🔐 ${isBn ? 'পাসওয়ার্ড পরিবর্তন করুন' : 'Change Account Password'}</h3>
          <button type="button" id="closeChangePwdModalBtn" style="background:none; border:none; color:#fff; font-size:1.3rem; cursor:pointer; line-height:1;">&times;</button>
        </div>
        <form id="modalChangePwdForm" style="padding:22px;">
          <div class="form-group" style="margin-bottom:14px;">
            <label class="form-label required">${isBn ? 'বর্তমান পাসওয়ার্ড' : 'Current Password'}</label>
            <input type="password" id="modalCurrPwd" class="form-control" placeholder="••••••••" required autocomplete="current-password">
          </div>
          <div class="form-group" style="margin-bottom:14px;">
            <label class="form-label required">${isBn ? 'নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'New Password (min 6 chars)'}</label>
            <input type="password" id="modalNewPwd" class="form-control" placeholder="••••••••" minlength="6" required autocomplete="new-password">
          </div>
          <div class="form-group" style="margin-bottom:18px;">
            <label class="form-label required">${isBn ? 'নতুন পাসওয়ার্ড নিশ্চিত করুন' : 'Confirm New Password'}</label>
            <input type="password" id="modalConfirmPwd" class="form-control" placeholder="••••••••" minlength="6" required autocomplete="new-password">
          </div>
          <div style="display:flex; gap:10px; justify-content:flex-end;">
            <button type="button" id="cancelChangePwdBtn" class="btn btn-secondary">${isBn ? 'বাতিল' : 'Cancel'}</button>
            <button type="submit" id="submitModalPwdBtn" class="btn btn-primary" style="background:#0284c7; font-weight:700;">
              🔐 ${isBn ? 'পাসওয়ার্ড আপডেট করুন' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(overlay);

    const closeModal = () => overlay.remove();
    document.getElementById('closeChangePwdModalBtn').addEventListener('click', closeModal);
    document.getElementById('cancelChangePwdBtn').addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });

    const form = document.getElementById('modalChangePwdForm');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await this.submitPasswordChange({
        currentPassword: document.getElementById('modalCurrPwd').value,
        newPassword: document.getElementById('modalNewPwd').value,
        confirmPassword: document.getElementById('modalConfirmPwd').value,
        submitBtn: document.getElementById('submitModalPwdBtn'),
        resetFormEl: form,
        onSuccess: closeModal
      });
    });
  },

  /**
   * Shared Forgot / Reset Password flow via Email OTP for both login.html & admin-login.html
   */
  mountForgotPassword({ triggerId, loginContainerId, mountId, portal, prefillEmailInputId }) {
    const trigger = document.getElementById(triggerId);
    const loginContainer = document.getElementById(loginContainerId);
    const mountEl = document.getElementById(mountId);
    if (!trigger || !loginContainer || !mountEl) return;

    const isBn = () => this.getLanguage() === 'bn';
    let targetEmail = '';

    const render = () => {
      const bn = isBn();
      mountEl.innerHTML = `
        <div id="forgotStepEmail">
          <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:14px; margin-bottom:16px;">
            <div style="font-weight:700; color:#0f172a; font-size:0.95rem; margin-bottom:4px;">🔑 ${bn ? 'পাসওয়ার্ড পুনরুদ্ধার (Email OTP)' : 'Password Recovery (Email OTP)'}</div>
            <div style="font-size:0.83rem; color:#64748b;">
              ${bn ? 'আপনার নিবন্ধিত ইমেইল লিখুন — সেখানে ৬-ডিজিটের রিসেট ওটিপি কোড পাঠানো হবে।' : 'Enter your registered email address to receive a 6-digit password reset OTP.'}
            </div>
          </div>
          <div class="form-group">
            <label class="form-label required">${bn ? 'নিবন্ধিত ইমেইল' : 'Registered Email'}</label>
            <input type="email" id="fpEmailInput" class="form-control" placeholder="user@example.com" required>
          </div>
          <button type="button" id="fpSendOtpBtn" class="btn btn-primary btn-block btn-lg" style="background:#0284c7; font-weight:700; margin-top:16px;">
            📧 ${bn ? 'রিসেট ওটিপি পাঠান' : 'Send Reset OTP'}
          </button>
          <button type="button" id="fpBackFromEmailBtn" class="btn btn-secondary btn-block" style="margin-top:10px;">
            &larr; ${bn ? 'লগইনে ফিরে যান' : 'Back to Sign In'}
          </button>
        </div>

        <div id="forgotStepReset" style="display:none;">
          <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; padding:14px; margin-bottom:16px; text-align:center;">
            <div style="font-weight:700; color:#1e40af; font-size:0.93rem;">✉️ ${bn ? 'ইমেইল ওটিপি যাচাই ও নতুন পাসওয়ার্ড' : 'Verify OTP & Set New Password'}</div>
            <div style="font-size:0.82rem; color:#3b82f6; margin-top:4px;">
              ${bn ? '৬-ডিজিট কোড পাঠানো হয়েছে:' : 'Verification code sent to:'} <strong id="fpEmailShow"></strong>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label required">${bn ? '৬-ডিজিট ওটিপি কোড' : '6-Digit OTP Code'}</label>
            <input type="text" id="fpOtpInput" class="form-control" maxlength="6" inputmode="numeric" placeholder="• • • • • •" style="font-size:1.35rem; letter-spacing:6px; text-align:center; font-weight:700;">
          </div>
          <div class="form-group">
            <label class="form-label required">${bn ? 'নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'New Password (min 6 chars)'}</label>
            <input type="password" id="fpNewPwdInput" class="form-control" placeholder="••••••••" minlength="6" autocomplete="new-password">
          </div>
          <div class="form-group">
            <label class="form-label required">${bn ? 'নতুন পাসওয়ার্ড নিশ্চিত করুন' : 'Confirm New Password'}</label>
            <input type="password" id="fpConfirmPwdInput" class="form-control" placeholder="••••••••" minlength="6" autocomplete="new-password">
          </div>
          <button type="button" id="fpSubmitResetBtn" class="btn btn-primary btn-block btn-lg" style="background:#059669; border-color:#059669; font-weight:700; margin-top:14px;">
            🔐 ${bn ? 'নতুন পাসওয়ার্ড সেট করুন' : 'Reset Password'}
          </button>
          <div style="display:flex; gap:8px; margin-top:10px;">
            <button type="button" id="fpResendOtpBtn" class="btn btn-secondary" style="flex:1;">
              🔄 ${bn ? 'পুনরায় ওটিপি' : 'Resend OTP'}
            </button>
            <button type="button" id="fpBackFromResetBtn" class="btn btn-secondary" style="flex:1;">
              &larr; ${bn ? 'লগইনে ফিরে যান' : 'Back to Login'}
            </button>
          </div>
        </div>
      `;

      const showLogin = () => {
        mountEl.style.display = 'none';
        loginContainer.style.display = 'block';
        trigger.style.display = '';
      };

      const sendOtp = async (btn) => {
        const emailVal = document.getElementById('fpEmailInput').value.trim();
        if (!emailVal) {
          window.showToast(isBn() ? 'অনুগ্রহ করে নিবন্ধিত ইমেইল লিখুন।' : 'Please enter your registered email.', 'error');
          return;
        }
        const orig = btn.innerHTML;
        try {
          btn.disabled = true;
          btn.innerText = isBn() ? 'ওটিপি পাঠানো হচ্ছে...' : 'Sending OTP...';
          const res = await window.api.post('/api/auth/forgot-password', { email: emailVal, portal });
          targetEmail = res.email || emailVal;
          document.getElementById('fpEmailShow').innerText = targetEmail;
          document.getElementById('forgotStepEmail').style.display = 'none';
          document.getElementById('forgotStepReset').style.display = 'block';
          document.getElementById('fpOtpInput').focus();
          if (res.dev_otp) {
            console.log('%c[Dev Reset OTP]: ' + res.dev_otp, 'color:#0284c7; font-size:15px; font-weight:bold;');
          }
          window.showToast(res.message || (isBn() ? 'রিসেট ওটিপি পাঠানো হয়েছে।' : 'Reset OTP sent.'), 'info');
        } catch (err) {
          window.showToast(err.message || (isBn() ? 'ওটিপি পাঠানো যায়নি।' : 'Could not send reset OTP.'), 'error');
        } finally {
          btn.disabled = false;
          btn.innerHTML = orig;
        }
      };

      document.getElementById('fpSendOtpBtn').addEventListener('click', (e) => sendOtp(e.currentTarget));
      document.getElementById('fpResendOtpBtn').addEventListener('click', (e) => sendOtp(e.currentTarget));
      document.getElementById('fpBackFromEmailBtn').addEventListener('click', showLogin);
      document.getElementById('fpBackFromResetBtn').addEventListener('click', showLogin);

      document.getElementById('fpSubmitResetBtn').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const otp = document.getElementById('fpOtpInput').value.trim();
        const newPassword = document.getElementById('fpNewPwdInput').value;
        const confirmPassword = document.getElementById('fpConfirmPwdInput').value;

        if (!otp || otp.length !== 6) {
          window.showToast(isBn() ? 'সঠিক ৬-ডিজিট ওটিপি কোড লিখুন।' : 'Enter a valid 6-digit OTP.', 'error');
          return;
        }
        if (!newPassword || newPassword.length < 6) {
          window.showToast(isBn() ? 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' : 'Password must be at least 6 characters.', 'error');
          return;
        }
        if (newPassword !== confirmPassword) {
          window.showToast(isBn() ? 'নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।' : 'Passwords do not match.', 'error');
          return;
        }

        const orig = btn.innerHTML;
        try {
          btn.disabled = true;
          btn.innerText = isBn() ? 'রিসেট হচ্ছে...' : 'Resetting password...';
          const res = await window.api.post('/api/auth/reset-password', {
            email: targetEmail,
            otp,
            new_password: newPassword,
            confirm_password: confirmPassword
          });
          window.showToast(res.message || (isBn() ? '✅ পাসওয়ার্ড পরিবর্তন হয়েছে!' : '✅ Password reset successful!'), 'success');
          const mainEmail = prefillEmailInputId ? document.getElementById(prefillEmailInputId) : null;
          if (mainEmail) mainEmail.value = targetEmail;
          showLogin();
        } catch (err) {
          window.showToast(err.message || (isBn() ? 'পাসওয়ার্ড রিসেট ব্যর্থ হয়েছে।' : 'Password reset failed.'), 'error');
        } finally {
          btn.disabled = false;
          btn.innerHTML = orig;
        }
      });
    };

      trigger.addEventListener('click', (e) => {
      e.preventDefault();
      render();
      const prefillEl = prefillEmailInputId ? document.getElementById(prefillEmailInputId) : null;
      if (prefillEl && prefillEl.value.trim()) {
        document.getElementById('fpEmailInput').value = prefillEl.value.trim();
      }
      loginContainer.style.display = 'none';
      trigger.style.display = 'none';
      mountEl.style.display = 'block';
    });
  },

  /**
   * Shared Customer Portal Widget: Debit Card (with Number Reveal, Activate, Block, Blocked Notice) + Cheque Book Status
   */
  mountCustomerCardAndChequeWidget(containerId, userObj, onRefreshCallback) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const u = userObj || {};
    const cust = u.customer || u;
    const isBn = this.getLanguage() === 'bn';

    const cardStatus = cust.card_status || 'Not Issued';
    const fullCardNo = cust.card_number || null;
    const maskedCardNo = cust.card_number_masked || (isBn ? 'এখনো ইস্যু হয়নি' : 'Not Issued');
    const cardCvc = cust.card_cvc || null;
    const hasCardPin = Boolean(cust.has_card_pin ?? u.has_card_pin);
    const cardDelivered = ['Inactive', 'Active', 'Blocked'].includes(cardStatus);
    const expiryDate = cust.card_expiry_date
      ? new Date(cust.card_expiry_date).toLocaleDateString('en-US', { month: '2-digit', year: '2-digit' })
      : '--/--';
    const lifecycle = cust.card_lifecycle || {};
    const yearsPaid = parseInt(cust.card_annual_fee_years_paid ?? lifecycle.years_paid ?? 0, 10);
    const renewalCount = parseInt(cust.card_renewal_count ?? lifecycle.renewal_count ?? 0, 10);
    const isAnnualFeeDue = Boolean(lifecycle.is_annual_fee_due);
    const annualFeeHold = Boolean(cust.card_annual_fee_hold || lifecycle.annual_fee_hold || isAnnualFeeDue);
    const isRenewalDue = Boolean(lifecycle.is_renewal_due);
    const isRenewalEligible = Boolean(lifecycle.is_renewal_eligible);
    const canMakePurchases = lifecycle.can_make_purchases !== undefined
      ? Boolean(lifecycle.can_make_purchases)
      : Boolean(cardStatus === 'Active' && !annualFeeHold && !isRenewalDue);
    const dueAmount = Number(lifecycle.due_amount || (annualFeeHold ? 690 : 0));
    const nextAnnualDueStr = lifecycle.next_annual_fee_due_at
      ? new Date(lifecycle.next_annual_fee_due_at).toLocaleDateString('en-GB')
      : '-';

    const chequeNo = cust.cheque_book_number || '-';
    const chequeStatus = cust.cheque_book_status || 'Not Issued';
    const leavesRemaining = parseInt(cust.cheque_book_leaves_remaining || 0, 10);

    let cardBg = 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%)';
    if (cardStatus === 'Active') cardBg = 'linear-gradient(135deg, #065f46 0%, #0284c7 100%)';
    else if (cardStatus === 'Blocked') cardBg = 'linear-gradient(135deg, #7f1d1d 0%, #991b1b 100%)';
    else if (cardStatus === 'Pending Pickup' || cardStatus === 'Not Issued') cardBg = 'linear-gradient(135deg, #334155 0%, #475569 100%)';

    const cardPolicyStripHtml = fullCardNo || cardStatus !== 'Not Issued' ? `
      <div style="background:${annualFeeHold || isRenewalDue ? '#fef2f2' : (isRenewalEligible ? '#fffbeb' : '#f8fafc')}; border:1px solid ${annualFeeHold || isRenewalDue ? '#fca5a5' : (isRenewalEligible ? '#fcd34d' : '#e2e8f0')}; border-radius:8px; padding:10px 12px; font-size:0.78rem; color:#334155; margin-bottom:10px; line-height:1.55;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
          <span>📅 <strong>${isBn ? 'মেয়াদকাল:' : 'Validity:'}</strong> ${isBn ? '৫ বছর' : '5 Years'}${renewalCount > 0 ? ` (${isBn ? `রিনিউ #${renewalCount} · নতুন নম্বর ও CVC` : `Renewed #${renewalCount} · New No & CVC`})` : ''}</span>
          ${isRenewalDue
            ? `<span style="background:#fee2e2; color:#b91c1c; padding:1px 7px; border-radius:999px; font-weight:700; font-size:0.71rem;">⚠️ ${isBn ? '৫-বছর মেয়াদ উত্তীর্ণ — Renewal প্রয়োজন' : 'Expired — 5-Yr Renewal Due'}</span>`
            : (isRenewalEligible ? `<span style="background:#fef3c7; color:#92400e; padding:1px 7px; border-radius:999px; font-weight:700; font-size:0.71rem;">🔁 ${isBn ? 'Renewal উইন্ডো চালু' : 'Renewal Window Open'}</span>` : '')}
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-top:4px;">
          <span>💳 <strong>${isBn ? 'বার্ষিক চার্জ:' : 'Yearly Charge:'}</strong> ${isBn ? '৳৬৯০/বছর' : 'BDT 690/yr'} (${isBn ? `পরিশোধিত: ${yearsPaid} বছর` : `Paid: ${yearsPaid} yr(s)`}, ${isBn ? 'পরবর্তী:' : 'Next:'} ${nextAnnualDueStr})</span>
          ${annualFeeHold ? `
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
              <button type="button" id="btnPayAnnualCardFee" style="background:#dc2626; color:#fff; border:none; border-radius:6px; padding:3px 9px; font-size:0.72rem; font-weight:700; cursor:pointer;">
                💰 ${isBn ? `বকেয়া ৳${dueAmount.toFixed(0)} পরিশোধ` : `Pay Due BDT ${dueAmount.toFixed(0)}`}
              </button>
              <a href="/customer/deposit.html" style="background:#0f766e; color:#fff; text-decoration:none; border-radius:6px; padding:3px 9px; font-size:0.72rem; font-weight:700;">
                📥 ${isBn ? 'ডিপোজিট করুন' : 'Deposit Now'}
              </a>
            </div>
          ` : ''}
        </div>
        ${annualFeeHold ? `
          <div style="margin-top:8px; padding:7px 9px; background:#fee2e2; border:1px solid #fecaca; border-radius:6px; color:#991b1b; font-size:0.74rem; line-height:1.45;">
            🚫 <strong>${isBn ? `কার্ড কেনাকাটা সাময়িক বন্ধ (বকেয়া ৳${dueAmount.toFixed(0)})` : `Card Purchases On Hold (Due BDT ${dueAmount.toFixed(0)})`}:</strong>
            ${isBn
              ? 'অ্যাকাউন্টের বাকি সব ব্যাংকিং সেবা স্বাভাবিক থাকবে, তবে ডিপোজিট করে বার্ষিক ৳৬৯০ পরিশোধ না হওয়া পর্যন্ত কার্ড দিয়ে কেনাকাটা করা যাবে না।'
              : 'All other banking services remain normal, but Debit Card shopping is blocked until BDT 690 is deposited and settled.'}
          </div>
        ` : ''}
        ${cardDelivered && cardStatus !== 'Blocked' ? `
          <div style="margin-top:8px; padding-top:8px; border-top:1px dashed #cbd5e1; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
            <span>🔑 <strong>${isBn ? 'কার্ড পিন (PIN):' : 'Card PIN:'}</strong>
              ${hasCardPin
                ? `<span style="color:#059669; font-weight:700;">✅ ${isBn ? 'সেট করা আছে (****)' : 'Set (****)'}</span>`
                : `<span style="color:#b45309; font-weight:700;">⚠️ ${isBn ? 'সেট নেই — Email OTP দিয়ে সেট করুন' : 'Not Set — Verify Email OTP to Set'}</span>`}
            </span>
            <div style="display:flex; gap:5px; flex-wrap:wrap;">
              <button type="button" id="btnToggleCardPinPanel" style="background:#0f172a; color:#fff; border:none; border-radius:6px; padding:3px 9px; font-size:0.71rem; font-weight:700; cursor:pointer;">
                🔢 ${hasCardPin ? (isBn ? 'পিন পরিবর্তন (OTP)' : 'Change PIN') : (isBn ? 'পিন সেট করুন (OTP)' : 'Set Card PIN (OTP)')}
              </button>
              ${hasCardPin ? `
                <button type="button" id="btnToggleCardPinRecovery" style="background:#b45309; color:#fff; border:none; border-radius:6px; padding:3px 9px; font-size:0.71rem; font-weight:700; cursor:pointer;">
                  🔓 ${isBn ? 'পিন ভুলে গেছেন? (Recovery PIN)' : 'Recovery PIN'}
                </button>
              ` : ''}
            </div>
          </div>
          <div id="cardPinSetupPanel" data-mode="${hasCardPin ? 'CHANGE' : 'SET'}" style="display:${!hasCardPin && cardStatus === 'Active' ? 'block' : 'none'}; margin-top:8px; background:#ffffff; border:1px solid #cbd5e1; border-radius:8px; padding:10px 12px;">
            <div id="cardPinPanelTitle" style="font-size:0.74rem; font-weight:800; color:#0f172a; margin-bottom:7px;">
              ${hasCardPin
                ? (isBn ? '🔑 ইমেইল OTP যাচাইয়ের মাধ্যমে কার্ড পিন পরিবর্তন করুন' : '🔑 Change Debit Card PIN via Email OTP')
                : (isBn ? '🔢 নতুন কার্ডের ৪-ডিজিট পিন সেট করুন (নিবন্ধিত ইমেইলে OTP যাবে)' : '🔢 Set New Card 4-Digit PIN via Email OTP')}
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:7px;">
              <button type="button" id="btnSendCardPinOtp" style="background:#0284c7; color:#fff; border:none; border-radius:6px; padding:5px 11px; font-size:0.73rem; font-weight:700; cursor:pointer;">
                📨 ${isBn ? 'ইমেইলে OTP পাঠান' : 'Send Email OTP'}
              </button>
              <span id="cardPinOtpStatus" style="display:none; font-size:0.71rem; color:#047857; font-weight:700;"></span>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
              <input type="text" id="cardPinOtpInput" maxlength="6" inputmode="numeric" placeholder="${isBn ? '৬-ডিজিট OTP' : '6-digit OTP'}" style="width:108px; padding:5px 8px; border:1px solid #94a3b8; border-radius:5px; font-size:0.74rem; font-weight:700;" />
              <input type="password" id="cardPinNew" maxlength="4" inputmode="numeric" placeholder="${isBn ? 'নতুন পিন (৪ ডিজিট)' : 'New 4-digit PIN'}" style="width:118px; padding:5px 8px; border:1px solid #94a3b8; border-radius:5px; font-size:0.74rem;" />
              <input type="password" id="cardPinConfirm" maxlength="4" inputmode="numeric" placeholder="${isBn ? 'কনফার্ম পিন' : 'Confirm PIN'}" style="width:105px; padding:5px 8px; border:1px solid #94a3b8; border-radius:5px; font-size:0.74rem;" />
              <button type="button" id="btnSaveCardPin" style="background:#059669; color:#fff; border:none; border-radius:5px; padding:5px 11px; font-size:0.73rem; font-weight:700; cursor:pointer;">
                ✅ ${isBn ? 'OTP দিয়ে সেভ করুন' : 'Verify & Save PIN'}
              </button>
            </div>
          </div>
        ` : ''}
      </div>
    ` : '';

    const cardPurchaseBoxHtml = cardStatus === 'Active' ? `
      <div style="background:${canMakePurchases ? '#f0fdf4' : '#fef2f2'}; border:1px solid ${canMakePurchases ? '#bbf7d0' : '#fca5a5'}; border-radius:8px; padding:10px 12px; margin-top:8px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">
          <strong style="font-size:0.78rem; color:${canMakePurchases ? '#166534' : '#991b1b'};">🛒 ${isBn ? 'দ্রুত কার্ড পেমেন্ট / ডেমো শপ' : 'Quick POS / Demo E-Commerce'}</strong>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <span style="font-size:0.7rem; font-weight:700; padding:1px 7px; border-radius:999px; background:${canMakePurchases ? '#dcfce7' : '#fee2e2'}; color:${canMakePurchases ? '#166534' : '#991b1b'};">
              ${canMakePurchases ? (isBn ? '✅ কেনাকাটা চালু' : '✅ Shopping Active') : (isBn ? '🚫 কেনাকাটা বন্ধ' : '🚫 Purchases Blocked')}
            </span>
            <a href="/ecommerce.html" target="_blank" rel="noopener" style="background:#0f172a; color:#fff; text-decoration:none; padding:2px 8px; border-radius:6px; font-size:0.71rem; font-weight:700;">
              🛍️ ${isBn ? 'ই-কমার্স স্টোর' : 'E-Commerce Shop'}
            </a>
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
          <input type="text" id="cardPurchaseMerchant" value="Smart Mart POS" placeholder="${isBn ? 'দোকানের নাম' : 'Merchant'}" style="flex:1.4; min-width:110px; padding:5px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.75rem;" />
          <input type="number" id="cardPurchaseAmount" value="250" min="1" step="0.01" placeholder="${isBn ? 'টাকা' : 'Amount'}" style="width:92px; padding:5px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:0.75rem;" />
          <button type="button" id="btnTestCardPurchase" style="background:${canMakePurchases ? '#0284c7' : '#b91c1c'}; color:#fff; border:none; border-radius:6px; padding:5px 10px; font-size:0.75rem; font-weight:700; cursor:pointer;">
            💳 ${isBn ? 'পেমেন্ট করুন' : 'Pay Now'}
          </button>
        </div>
      </div>
    ` : '';

    let cardActionsHtml = '';
    if (cardStatus === 'Inactive') {
      cardActionsHtml = `
        <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; padding:10px 12px; font-size:0.82rem; color:#1e40af; margin-bottom:10px;">
          ${isBn ? '📦 আপনার কার্ড ডেলিভারি সম্পন্ন হয়েছে! ব্যবহার শুরু করতে নিচের বাটনে ক্লিক করে কার্ডটি অ্যাক্টিভ করুন, তারপর ইমেইলে OTP নিয়ে ৪-ডিজিট PIN সেট করে কেনাকাটা শুরু করুন।' : '📦 Your card has been delivered! Activate it below, then verify an Email OTP to set your 4-digit Card PIN for shopping.'}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" id="btnCustActivateCard" class="btn btn-success btn-sm" style="flex:1; font-weight:700;">
            ${isBn ? '🟢 কার্ড অ্যাক্টিভ করুন' : '🟢 Activate Card'}
          </button>
          <button type="button" id="btnCustBlockCard" class="btn btn-danger btn-sm" style="font-weight:700;">
            ${isBn ? '🔒 ব্লক করুন' : '🔒 Block Card'}
          </button>
        </div>
      `;
    } else if (cardStatus === 'Active') {
      cardActionsHtml = `
        <div style="background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; padding:10px 12px; font-size:0.82rem; color:#065f46; margin-bottom:10px;">
          ${isBn ? '🟢 আপনার ডেবিট কার্ড সম্পূর্ণ সক্রিয়। কার্ড হারিয়ে রি-ইস্যু বা ৫ বছর পর রিনিউ করলে কার্ড নম্বর ও CVC উভয়ই সম্পূর্ণ নতুন হবে।' : '🟢 Your Debit Card is Active. Both Re-issue and 5-Year Renewal issue a brand-new Card Number & new CVC.'}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <a href="/ecommerce.html" target="_blank" rel="noopener" class="btn btn-primary btn-sm" style="background:#0f172a; border-color:#0f172a; font-weight:700;">
            🛍️ ${isBn ? 'ডেমো শপে পেমেন্ট (PIN/OTP)' : 'Shop Online (PIN/OTP)'}
          </a>
          <button type="button" id="btnCustBlockCard" class="btn btn-danger btn-sm" style="flex:1; font-weight:700;">
            ${isBn ? '🔒 কার্ড ব্লক করুন (হারিয়ে গেলে)' : '🔒 Block Card (If Lost)'}
          </button>
          <a href="/customer/service-request.html?code=CARD_REPLACE" class="btn btn-secondary btn-sm" style="font-weight:600;">
            ${isBn ? '🔄 রি-ইস্যু (৳৩৪৫)' : '🔄 Re-issue (345 BDT)'}
          </a>
          <a href="/customer/service-request.html?code=CARD_RENEW" class="btn btn-secondary btn-sm" style="font-weight:600; border-color:#2563eb; color:#1d4ed8;">
            ${isBn ? '🔁 ৫-বছর রিনিউয়াল' : '🔁 Renew (5-Yr)'}
          </a>
        </div>
      `;
    } else if (cardStatus === 'Blocked') {
      cardActionsHtml = `
        <div style="background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:10px 12px; font-size:0.82rem; color:#991b1b; margin-bottom:10px; line-height:1.5;">
          <strong>${isBn ? '🔒 কার্ডটি ব্লক অবস্থায় আছে:' : '🔒 Card is Blocked:'}</strong>
          ${isBn ? 'ব্লক করা কার্ড নিজে থেকে অ্যাক্টিভ করা সম্ভব নয়। পুনরায় অ্যাক্টিভ করতে সার্ভিস রিকোয়েস্টে কমেন্ট করে আবেদন করুন, অথবা ৳৩৪৫ ব্যালেন্সে রি-ইস্যু করুন (সম্পূর্ণ নতুন কার্ড নম্বর ও নতুন CVC পাবেন)।' : 'Blocked cards cannot be self-activated. Submit a service request comment for Admin reactivation, or re-issue for BDT 345 (brand-new Card Number & new CVC).'}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <a href="/customer/service-request.html?code=CARD_ACTIVATE" class="btn btn-primary btn-sm" style="flex:1; background:#0284c7; border-color:#0284c7; text-align:center; font-weight:700;">
            ${isBn ? '🔓 অ্যাক্টিভ করার আবেদন (কমেন্ট)' : '🔓 Request Activation'}
          </a>
          <a href="/customer/service-request.html?code=CARD_REPLACE" class="btn btn-danger btn-sm" style="text-align:center; font-weight:700;">
            ${isBn ? '🔄 রি-ইস্যু (৳৩৪৫)' : '🔄 Re-issue (345 BDT)'}
          </a>
        </div>
      `;
    } else if (cardStatus === 'Pending Pickup') {
      cardActionsHtml = `
        <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:10px 12px; font-size:0.82rem; color:#92400e;">
          ${isBn
            ? (cust.card_ready_email_sent
              ? '📧 আপনার কার্ডটি শাখায় সংগ্রহের জন্য প্রস্তুত! ব্রাঞ্চে গিয়ে কার্ড সংগ্রহ করলে অ্যাডমিন ডেলিভারি নিশ্চিত করবেন, এরপর এখানে কার্ড নম্বর ও CVC দেখে অ্যাক্টিভ করতে পারবেন।'
              : '⏳ আপনার ডেবিট কার্ডটি প্রিন্টিং ও শাখায় পাঠানোর প্রক্রিয়ায় রয়েছে। শাখায় পৌঁছালে আপনাকে ইমেইলের মাধ্যমে জানানো হবে।')
            : (cust.card_ready_email_sent
              ? '📧 Your card is Ready at your branch! Once collected and marked Delivered, you can view CVC and activate it here.'
              : '⏳ Your Debit Card is queued for branch issuance. You will receive an email when ready for pickup.')}
        </div>
      `;
    } else {
      cardActionsHtml = `
        <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; font-size:0.82rem; color:#64748b;">
          ${isBn ? 'কেওয়াইসি অনুমোদিত হলে আপনার ৫ বছর মেয়াদী বিনামূল্যে ডেবিট কার্ড ও ১০ পাতার চেকবই স্বয়ংক্রিয়ভাবে তৈরি হবে।' : 'Your free 5-year Debit Card and 10-leaf Cheque Book will be provisioned automatically once KYC is approved.'}
        </div>
      `;
    }

    container.innerHTML = `
      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap:24px; margin-bottom:24px;">
        <!-- Virtual Debit Card Box -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">${isBn ? '💳 আমার ডেবিট কার্ড (৫ বছর মেয়াদী)' : '💳 My Debit Card (5-Yr Validity)'}</h3>
            ${this.renderStatusBadge(cardStatus)}
          </div>
          <div class="card-body">
            <div style="background:${cardBg}; color:#fff; border-radius:14px; padding:20px; margin-bottom:12px; box-shadow:0 8px 20px rgba(15,23,42,0.18); position:relative; overflow:hidden;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:18px;">
                <span style="font-weight:800; font-size:0.95rem; letter-spacing:0.5px;">SMART BANKING PLC</span>
                <span style="font-size:0.75rem; background:rgba(255,255,255,0.2); padding:3px 10px; border-radius:999px; font-weight:700;">DEBIT</span>
              </div>
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:16px;">
                <div id="portalCardNumDisplay" style="font-family:ui-monospace, monospace; font-size:1.2rem; font-weight:800; letter-spacing:2px;">
                  ${cardDelivered ? (fullCardNo || maskedCardNo) : maskedCardNo}
                </div>
                ${cardDelivered && fullCardNo ? `
                  <button type="button" id="btnToggleCardMask" style="background:rgba(255,255,255,0.18); color:#fff; border:1px solid rgba(255,255,255,0.3); border-radius:6px; padding:4px 8px; font-size:0.72rem; cursor:pointer;">
                    👁️ ${isBn ? 'মাস্ক' : 'Mask'}
                  </button>
                ` : ''}
              </div>
              <div style="display:flex; justify-content:space-between; align-items:flex-end; font-size:0.78rem; opacity:0.95; gap:10px;">
                <div>
                  <div style="font-size:0.65rem; opacity:0.75; text-transform:uppercase;">${isBn ? 'কার্ডধারী' : 'CARD HOLDER'}</div>
                  <div style="font-weight:700;">${(u.full_name || 'CUSTOMER').toUpperCase()}</div>
                </div>
                <div style="text-align:center;">
                  <div style="font-size:0.65rem; opacity:0.75; text-transform:uppercase;">CVC</div>
                  <div style="display:inline-flex; align-items:center; gap:5px;">
                    <span id="portalCardCvcDisplay" style="font-family:ui-monospace, monospace; font-weight:800;">${cardDelivered && cardCvc ? '***' : '---'}</span>
                    ${cardDelivered && cardCvc ? `
                      <button type="button" id="btnToggleCardCvc" style="background:rgba(255,255,255,0.2); color:#fff; border:1px solid rgba(255,255,255,0.3); border-radius:4px; padding:1px 5px; font-size:0.68rem; cursor:pointer;">👁️</button>
                    ` : ''}
                  </div>
                </div>
                <div style="text-align:right;">
                  <div style="font-size:0.65rem; opacity:0.75; text-transform:uppercase;">${isBn ? 'মেয়াদ (৫ বছর)' : 'VALID THRU'}</div>
                  <div style="font-weight:700;">${expiryDate}</div>
                </div>
              </div>
            </div>
            ${cardPolicyStripHtml}
            ${cardActionsHtml}
            ${cardPurchaseBoxHtml}
          </div>
        </div>

        <!-- Cheque Book Box -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">${isBn ? '📒 আমার চেকবই ও পাতার হিসাব' : '📒 My Cheque Book & Leaves'}</h3>
            ${this.renderStatusBadge(chequeStatus)}
          </div>
          <div class="card-body" style="display:flex; flex-direction:column; justify-content:space-between; gap:14px;">
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:16px;">
              <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px; align-items:center;">
                <div>
                  <div style="font-size:0.75rem; color:#64748b; font-weight:600;">${isBn ? 'চেকবই নম্বর' : 'Cheque Book Serial'}</div>
                  <div style="font-family:ui-monospace, monospace; font-weight:800; color:#0f172a; font-size:1rem; margin-top:2px;">${chequeNo}</div>
                </div>
                <div style="text-align:right;">
                  <div style="font-size:0.75rem; color:#64748b; font-weight:600;">${isBn ? 'অবশিষ্ট চেক পাতা' : 'Leaves Remaining'}</div>
                  <div style="font-size:1.75rem; font-weight:800; color:${leavesRemaining > 0 ? '#059669' : '#dc2626'}; line-height:1.1;">
                    ${leavesRemaining} <span style="font-size:0.85rem; font-weight:600;">${isBn ? 'পাতা' : 'leaves'}</span>
                  </div>
                </div>
              </div>
              <div style="margin-top:12px; padding-top:10px; border-top:1px dashed #cbd5e1; font-size:0.8rem; color:#475569; line-height:1.5;">
                ${chequeStatus === 'Pending Pickup'
                  ? (cust.cheque_ready_email_sent
                    ? (isBn ? '📧 আপনার চেকবই শাখায় প্রস্তুত! NID নিয়ে শাখা থেকে সংগ্রহ করুন।' : '📧 Your cheque book is Ready at branch! Collect with NID.')
                    : (isBn ? '⏳ নতুন অ্যাকাউন্টের ১০ পাতার স্টার্টার চেকবই প্রস্তুত হচ্ছে। ব্রাঞ্চে আসলে ইমেইলে জানানো হবে।' : '⏳ Starter 10-leaf Cheque Book is being prepared. You will get an email once ready.'))
                  : (chequeStatus === 'Delivered'
                    ? (isBn ? '✅ চেকবই ডেলিভারি সম্পন্ন হয়েছে। পাতা শেষ হয়ে গেলে নিচ থেকে ৳৩৪৫ ফি পরিশোধ করে নতুন চেকবই আবেদন করুন।' : '✅ Delivered. Once finished, order a new book below for BDT 345.')
                    : (isBn ? 'কেওয়াইসি অনুমোদনের পর ১০ পাতার ফ্রি স্টার্টার চেকবই ইস্যু করা হবে।' : 'A free 10-leaf starter cheque book is issued upon KYC approval.'))}
              </div>
            </div>

            <div style="background:#f0f9ff; border:1px solid #bae6fd; border-radius:8px; padding:10px 12px; font-size:0.78rem; color:#0369a1; line-height:1.5;">
              💰 <strong>${isBn ? 'ফি নির্দেশিকা:' : 'Card & Cheque Fees:'}</strong>
              ${isBn
                ? 'কার্ড রি-ইস্যু <strong>৳৩৪৫</strong> (নতুন নম্বর ও CVC) &bull; বার্ষিক কার্ড চার্জ <strong>৳৬৯০/বছর</strong> &bull; চেকবই <strong>৳৩৪৫</strong> &bull; বান্ডেল <strong>৳৬৯০</strong>'
                : 'Card Re-issue <strong>BDT 345</strong> (New No & CVC) &bull; Yearly Card Charge <strong>BDT 690/yr</strong> &bull; Cheque Book <strong>BDT 345</strong>'}
            </div>

            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <a href="/customer/service-request.html?code=CHEQUE_BOOK" class="btn btn-primary btn-sm" style="flex:1; text-align:center; font-weight:700;">
                ${isBn ? '📒 নতুন চেকবই (৳৩৪৫)' : '📒 Order Cheque Book (345)'}
              </a>
              <a href="/customer/service-request.html?code=CARD_AND_CHEQUE" class="btn btn-secondary btn-sm" style="flex:1; text-align:center; font-weight:700; border-color:#7c3aed; color:#6d28d9;">
                ${isBn ? '💳+📒 উভয়ই একসাথে (৳৬৯০)' : '💳+📒 Both Bundle (690)'}
              </a>
            </div>
          </div>
        </div>
      </div>
    `;

    // Wire show/hide card digits
    const toggleMaskBtn = document.getElementById('btnToggleCardMask');
    if (toggleMaskBtn && fullCardNo) {
      let showingFull = true;
      toggleMaskBtn.addEventListener('click', () => {
        showingFull = !showingFull;
        const disp = document.getElementById('portalCardNumDisplay');
        if (disp) disp.innerText = showingFull ? fullCardNo : maskedCardNo;
        toggleMaskBtn.innerText = showingFull ? `👁️ ${isBn ? 'মাস্ক' : 'Mask'}` : `👁️ ${isBn ? 'দেখুন' : 'Show'}`;
      });
    }

    // Wire show/hide CVC digits
    const toggleCvcBtn = document.getElementById('btnToggleCardCvc');
    if (toggleCvcBtn && cardCvc) {
      let showingCvc = false;
      toggleCvcBtn.addEventListener('click', () => {
        showingCvc = !showingCvc;
        const disp = document.getElementById('portalCardCvcDisplay');
        if (disp) disp.innerText = showingCvc ? cardCvc : '***';
        toggleCvcBtn.innerText = showingCvc ? '🙈' : '👁️';
      });
    }

    // Wire Pay Yearly Card Fee button
    const payAnnualBtn = document.getElementById('btnPayAnnualCardFee');
    if (payAnnualBtn) {
      payAnnualBtn.addEventListener('click', async () => {
        try {
          payAnnualBtn.disabled = true;
          const res = await window.api.post('/api/auth/me/card-annual-fee', {});
          window.showToast(res.message || (isBn ? '✅ বার্ষিক চার্জ ৳৬৯০ পরিশোধ সম্পন্ন!' : '✅ Annual card fee paid!'), 'success');
          if (typeof onRefreshCallback === 'function') await onRefreshCallback();
        } catch (err) {
          window.showToast(err.message || (isBn ? 'বার্ষিক চার্জ পরিশোধ করা যায়নি।' : 'Could not pay annual fee.'), 'error');
          payAnnualBtn.disabled = false;
        }
      });
    }

    // Wire Activate Card button
    const actBtn = document.getElementById('btnCustActivateCard');
    if (actBtn) {
      actBtn.addEventListener('click', async () => {
        try {
          actBtn.disabled = true;
          const res = await window.api.post('/api/auth/me/card-activate', {});
          window.showToast(res.message || (isBn ? '✅ কার্ড সফলভাবে অ্যাক্টিভ হয়েছে!' : '✅ Card activated!'), 'success');
          if (typeof onRefreshCallback === 'function') await onRefreshCallback();
        } catch (err) {
          window.showToast(err.message || (isBn ? 'কার্ড অ্যাক্টিভেশন ব্যর্থ হয়েছে।' : 'Activation failed.'), 'error');
          actBtn.disabled = false;
        }
      });
    }

    // Wire 4-Digit Card PIN Set / Change / Recovery via Registered Email OTP
    let activePinMode = hasCardPin ? 'CHANGE' : 'SET';
    let cardPinOtpToken = '';
    const togglePinBtn = document.getElementById('btnToggleCardPinPanel');
    const recoveryPinBtn = document.getElementById('btnToggleCardPinRecovery');
    const pinPanel = document.getElementById('cardPinSetupPanel');
    const pinTitleEl = document.getElementById('cardPinPanelTitle');
    const sendPinOtpBtn = document.getElementById('btnSendCardPinOtp');
    const pinOtpStatusEl = document.getElementById('cardPinOtpStatus');

    const openPinPanel = (targetMode) => {
      if (!pinPanel) return;
      const isSameOpen = pinPanel.style.display !== 'none' && activePinMode === targetMode;
      if (isSameOpen) {
        pinPanel.style.display = 'none';
        return;
      }
      activePinMode = targetMode;
      cardPinOtpToken = '';
      if (pinOtpStatusEl) {
        pinOtpStatusEl.style.display = 'none';
        pinOtpStatusEl.innerHTML = '';
      }
      if (pinTitleEl) {
        if (targetMode === 'RECOVERY') {
          pinTitleEl.innerText = isBn
            ? '🔓 পিন ভুলে গেছেন? (Recovery PIN — নিবন্ধিত ইমেইলে OTP পাঠিয়ে নতুন পিন সেট করুন)'
            : '🔓 Forgot Card PIN? Recover via 6-Digit Email OTP';
        } else if (hasCardPin) {
          pinTitleEl.innerText = isBn ? '🔑 ইমেইল OTP যাচাইয়ের মাধ্যমে কার্ড পিন পরিবর্তন করুন' : '🔑 Change Debit Card PIN via Email OTP';
        } else {
          pinTitleEl.innerText = isBn ? '🔢 নতুন কার্ডের ৪-ডিজিট পিন সেট করুন (নিবন্ধিত ইমেইলে OTP যাবে)' : '🔢 Set New Card 4-Digit PIN via Email OTP';
        }
      }
      pinPanel.style.display = 'block';
    };

    if (togglePinBtn) {
      togglePinBtn.addEventListener('click', () => openPinPanel(hasCardPin ? 'CHANGE' : 'SET'));
    }
    if (recoveryPinBtn) {
      recoveryPinBtn.addEventListener('click', () => openPinPanel('RECOVERY'));
    }
    if (sendPinOtpBtn) {
      sendPinOtpBtn.addEventListener('click', async () => {
        try {
          sendPinOtpBtn.disabled = true;
          const res = await window.api.post('/api/auth/me/card-pin/request-otp', { mode: activePinMode });
          cardPinOtpToken = res.otp_token || '';
          if (pinOtpStatusEl) {
            pinOtpStatusEl.style.display = 'inline-block';
            pinOtpStatusEl.innerHTML = `${isBn ? '✅ OTP পাঠানো হয়েছে:' : '✅ OTP sent:'} <strong>${this.escapeHtml(res.masked_email || '')}</strong>${res.dev_otp ? ` (Dev OTP: <code>${this.escapeHtml(res.dev_otp)}</code>)` : ''}`;
          }
          window.showToast(res.message || (isBn ? '📧 ইমেইলে ৬-ডিজিট OTP পাঠানো হয়েছে!' : '📧 6-digit OTP sent to your email!'), 'success');
        } catch (err) {
          window.showToast(err.message || (isBn ? 'OTP পাঠানো যায়নি।' : 'Failed to send OTP.'), 'error');
        } finally {
          sendPinOtpBtn.disabled = false;
        }
      });
    }

    const savePinBtn = document.getElementById('btnSaveCardPin');
    if (savePinBtn) {
      savePinBtn.addEventListener('click', async () => {
        const otpEl = document.getElementById('cardPinOtpInput');
        const newPinEl = document.getElementById('cardPinNew');
        const confPinEl = document.getElementById('cardPinConfirm');
        const otp = otpEl ? otpEl.value.trim() : '';
        const newPin = newPinEl ? newPinEl.value.trim() : '';
        const confPin = confPinEl ? confPinEl.value.trim() : '';

        if (!cardPinOtpToken || !/^\d{6}$/.test(otp)) {
          window.showToast(isBn ? 'প্রথমে "ইমেইলে OTP পাঠান" ক্লিক করে ৬-ডিজিট OTP লিখুন।' : 'Click "Send Email OTP" first and enter the 6-digit OTP.', 'error');
          return;
        }
        if (!/^\d{4}$/.test(newPin)) {
          window.showToast(isBn ? 'নতুন পিন অবশ্যই ঠিক ৪ ডিজিটের সংখ্যা হতে হবে।' : 'New PIN must be exactly 4 digits.', 'error');
          return;
        }
        if (newPin !== confPin) {
          window.showToast(isBn ? 'নতুন পিন এবং কনফার্ম পিন মিলছে না।' : 'PIN and Confirm PIN do not match.', 'error');
          return;
        }
        try {
          savePinBtn.disabled = true;
          const res = await window.api.post('/api/auth/me/card-pin/confirm', {
            otp_token: cardPinOtpToken,
            otp,
            pin: newPin,
            confirm_pin: confPin,
          });
          window.showToast(res.message || (isBn ? '✅ কার্ড পিন সফলভাবে সেট হয়েছে!' : '✅ Card PIN saved!'), 'success');
          if (typeof onRefreshCallback === 'function') await onRefreshCallback();
        } catch (err) {
          window.showToast(err.message || (isBn ? 'OTP যাচাই বা পিন সেভ করা যায়নি।' : 'Failed to verify OTP & save PIN.'), 'error');
          savePinBtn.disabled = false;
        }
      });
    }

    // Wire Block Card button
    const blkBtn = document.getElementById('btnCustBlockCard');
    if (blkBtn) {
      blkBtn.addEventListener('click', async () => {
        const msg = isBn
          ? '⚠️ আপনি কি নিশ্চিত যে আপনার ডেবিট কার্ডটি ব্লক করতে চান?\n\nব্লক করার পর আপনি নিজে থেকে এটি অ্যাক্টিভ করতে পারবেন না — পুনরায় অ্যাক্টিভ করতে সার্ভিস রিকোয়েস্টের মাধ্যমে কমেন্ট করে ব্যাংক অ্যাডমিনের সহায়তা নিতে হবে।'
          : '⚠️ Are you sure you want to BLOCK your Debit Card?\n\nOnce blocked, you cannot self-activate it directly — you will need to submit a Service Request comment for Admin review.';
        if (!confirm(msg)) return;
        try {
          blkBtn.disabled = true;
          const res = await window.api.post('/api/auth/me/card-block', {});
          window.showToast(res.message || (isBn ? '🔒 কার্ডটি ব্লক করা হয়েছে।' : '🔒 Card blocked.'), 'success');
          if (typeof onRefreshCallback === 'function') await onRefreshCallback();
        } catch (err) {
          window.showToast(err.message || (isBn ? 'কার্ড ব্লক করা যায়নি।' : 'Failed to block card.'), 'error');
          blkBtn.disabled = false;
        }
      });
    }

    // Wire Debit Card POS/Shopping Purchase button
    const cardBuyBtn = document.getElementById('btnTestCardPurchase');
    if (cardBuyBtn) {
      cardBuyBtn.addEventListener('click', async () => {
        const amtEl = document.getElementById('cardPurchaseAmount');
        const merchEl = document.getElementById('cardPurchaseMerchant');
        const amount = parseFloat(amtEl ? amtEl.value : '0');
        const merchant = (merchEl ? merchEl.value : '').trim() || 'Merchant Purchase';
        if (!Number.isFinite(amount) || amount <= 0) {
          window.showToast(isBn ? 'সঠিক কেনাকাটার পরিমাণ লিখুন।' : 'Enter a valid purchase amount.', 'error');
          return;
        }
        try {
          cardBuyBtn.disabled = true;
          const res = await window.api.post('/api/auth/me/card-purchase', { amount, merchant });
          window.showToast(res.message || (isBn ? `✅ ৳${amount.toFixed(2)} কার্ড পেমেন্ট সম্পন্ন!` : `✅ Card payment BDT ${amount.toFixed(2)} completed!`), 'success');
          if (typeof onRefreshCallback === 'function') await onRefreshCallback();
        } catch (err) {
          window.showToast(err.message || (isBn ? 'কার্ড পেমেন্ট করা যায়নি।' : 'Card payment failed.'), 'error');
          cardBuyBtn.disabled = false;
        }
      });
    }
  },

  /**
   * Attaches a sticky synced horizontal scrollbar above every .table-responsive container
   * so users never need to scroll down long tables just to move the horizontal scrollbar.
   */
  initTopTableScrollbars() {
    if (typeof document === 'undefined') return;

    const attachTopBar = (wrap) => {
      if (!wrap || wrap.dataset.topScrollAttached === '1') return;
      wrap.dataset.topScrollAttached = '1';

      const topBar = document.createElement('div');
      topBar.className = 'table-top-scrollbar';
      const inner = document.createElement('div');
      inner.className = 'table-top-scrollbar-inner';
      topBar.appendChild(inner);

      if (wrap.parentNode) {
        wrap.parentNode.insertBefore(topBar, wrap);
      }

      let activeLeader = null; // 'top' | 'wrap' | null
      let isDraggingThumb = false;
      let ignoreTopUntil = 0;
      let ignoreWrapUntil = 0;
      let clearLeaderTimer = null;
      let lastInnerWidth = -1;

      const scheduleIdleReset = () => {
        clearTimeout(clearLeaderTimer);
        clearLeaderTimer = setTimeout(() => {
          if (!isDraggingThumb) activeLeader = null;
        }, 200);
      };

      const refreshTopBar = () => {
        const sw = wrap.scrollWidth || 0;
        const cw = wrap.clientWidth || 0;
        const maxWrapScroll = Math.max(0, sw - cw);

        if (maxWrapScroll > 2) {
          topBar.style.display = 'block';
          wrap.classList.add('has-top-scrollbar');

          const topCw = topBar.clientWidth || cw;
          const exactWidth = Math.ceil(topCw + maxWrapScroll);
          if (Math.abs(exactWidth - lastInnerWidth) >= 1) {
            inner.style.width = `${exactWidth}px`;
            lastInnerWidth = exactWidth;
          }

          if (activeLeader !== 'top' && !isDraggingThumb && Math.abs(topBar.scrollLeft - wrap.scrollLeft) > 2) {
            ignoreTopUntil = performance.now() + 120;
            topBar.scrollLeft = wrap.scrollLeft;
          }
        } else {
          topBar.style.display = 'none';
          wrap.classList.remove('has-top-scrollbar');
          lastInnerWidth = -1;
        }
      };

      const setLeader = (src, force = false) => {
        if (!force && isDraggingThumb) return;
        activeLeader = src;
        scheduleIdleReset();
      };

      topBar.addEventListener('pointerdown', () => {
        isDraggingThumb = true;
        setLeader('top', true);
      }, { passive: true });
      topBar.addEventListener('touchstart', () => setLeader('top', true), { passive: true });
      topBar.addEventListener('wheel', () => setLeader('top', true), { passive: true });
      topBar.addEventListener('mouseenter', (e) => {
        if (!e.buttons) setLeader('top');
      }, { passive: true });

      wrap.addEventListener('pointerdown', () => {
        isDraggingThumb = false;
        setLeader('wrap', true);
      }, { passive: true });
      wrap.addEventListener('touchstart', () => setLeader('wrap', true), { passive: true });
      wrap.addEventListener('wheel', () => setLeader('wrap', true), { passive: true });
      wrap.addEventListener('keydown', () => setLeader('wrap', true), { passive: true });
      wrap.addEventListener('mouseenter', (e) => {
        if (!e.buttons) setLeader('wrap');
      }, { passive: true });

      const clearDrag = () => {
        isDraggingThumb = false;
        scheduleIdleReset();
      };
      window.addEventListener('pointerup', clearDrag, { passive: true });
      window.addEventListener('pointercancel', clearDrag, { passive: true });
      window.addEventListener('mouseup', clearDrag, { passive: true });
      window.addEventListener('blur', clearDrag, { passive: true });

      topBar.addEventListener('scroll', () => {
        if (activeLeader === 'wrap' || performance.now() < ignoreTopUntil) return;
        activeLeader = 'top';
        scheduleIdleReset();
        ignoreWrapUntil = performance.now() + 140;
        if (Math.abs(wrap.scrollLeft - topBar.scrollLeft) >= 0.5) {
          wrap.scrollLeft = topBar.scrollLeft;
        }
      }, { passive: true });

      wrap.addEventListener('scroll', () => {
        if (activeLeader === 'top' || performance.now() < ignoreWrapUntil) return;
        activeLeader = 'wrap';
        scheduleIdleReset();
        ignoreTopUntil = performance.now() + 140;
        if (Math.abs(topBar.scrollLeft - wrap.scrollLeft) >= 0.5) {
          topBar.scrollLeft = wrap.scrollLeft;
        }
      }, { passive: true });

      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(refreshTopBar);
        ro.observe(wrap);
        if (wrap.firstElementChild) ro.observe(wrap.firstElementChild);
      }

      if (typeof MutationObserver === 'function') {
        const mo = new MutationObserver(() => requestAnimationFrame(refreshTopBar));
        mo.observe(wrap, { childList: true, subtree: true });
      }

      window.addEventListener('resize', refreshTopBar);
      requestAnimationFrame(refreshTopBar);
    };

    const scanAllTables = () => {
      document.querySelectorAll('.table-responsive').forEach(attachTopBar);
    };

    scanAllTables();

    if (!this._topScrollBodyObserver && typeof MutationObserver === 'function' && document.body) {
      this._topScrollBodyObserver = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.addedNodes && m.addedNodes.length > 0) {
            scanAllTables();
            break;
          }
        }
      });
      this._topScrollBodyObserver.observe(document.body, { childList: true, subtree: true });
    }
  }
};

window.UI = UI;
window.openChangePasswordModal = function() {
  if (window.UI && typeof window.UI.openChangePasswordModal === 'function') {
    window.UI.openChangePasswordModal();
  }
};
window.confirmPurgeTestData = function() {
  if (window.UI && typeof window.UI.confirmPurgeTestData === 'function') {
    window.UI.confirmPurgeTestData();
  }
};

// Automatically initialize Floating AI Assistant & Language Switcher on every page
if (typeof document !== 'undefined') {
  const initCommon = () => {
    if (window.UI) {
      window.UI.mountLanguageSwitcher();
      window.UI.applyPortalTranslations();
      window.UI.initFloatingAIAssistant();
      window.UI.initTopTableScrollbars();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCommon);
  } else {
    initCommon();
  }
}
