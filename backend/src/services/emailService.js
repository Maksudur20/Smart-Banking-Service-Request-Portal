const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = parseInt(process.env.SMTP_PORT || '465', 10);
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  const user = process.env.SMTP_USER || process.env.EMAIL_USER;
  const rawPass = process.env.SMTP_PASS || process.env.EMAIL_PASS;
  const pass = rawPass && host.includes('gmail.com') ? String(rawPass).replace(/\s+/g, '') : rawPass;

  if (user && pass) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass }
    });
  }
  return transporter;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Shared Nodemailer dispatch helper with dev fallback
 */
async function sendEmail({ to, subject, html, label = 'Email', devOtp = null }) {
  const mailTransporter = getTransporter();

  if (!mailTransporter) {
    if (devOtp) {
      console.log(`\n======================================================`);
      console.log(`[DEV EMAIL FALLBACK - ${label}] 📨 Code: >>> ${devOtp} <<< to: ${to}`);
      console.log(`[EmailService] SMTP not configured in .env. Code logged above for local testing.`);
      console.log(`======================================================\n`);
      return { success: true, delivered: false, simulated: true, dev_otp: devOtp };
    }
    console.log(`[EmailService - Dev Simulated] ${label} to ${to}`);
    return { success: true, delivered: false, simulated: true };
  }

  try {
    const info = await mailTransporter.sendMail({
      from: process.env.EMAIL_FROM || `"Smart Banking PLC" <${process.env.SMTP_USER || process.env.EMAIL_USER}>`,
      to,
      subject,
      html
    });
    console.log(`[EmailService] ${label} delivered to ${to} (MessageId: ${info.messageId})`);
    return { success: true, delivered: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[EmailService] Failed to send ${label} via SMTP:`, err.message);
    return { success: false, delivered: false, error: err.message };
  }
}

/**
 * Send 2FA Login OTP Email to Admin
 */
async function sendAdminLoginOTP(email, otp) {
  const safeEmail = escapeHtml(email);
  const subject = `🔐 Smart Banking PLC — Admin Login OTP: ${otp}`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #0284c7, #0369a1); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem; letter-spacing: 0.5px;">Smart Banking PLC</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Officer Security & Two-Factor Authentication</p>
      </div>
      <div style="padding: 32px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem; line-height: 1.5; margin-top: 0;">
          A request to sign in to the <strong>Bank Officer Portal</strong> was initiated for <strong>${safeEmail}</strong>.
        </p>
        <p style="color: #64748b; font-size: 0.9rem;">
          Please use the following 6-digit verification code to complete your login:
        </p>
        <div style="margin: 24px 0; text-align: center;">
          <span style="display: inline-block; background: #f0f9ff; border: 2px dashed #0284c7; border-radius: 8px; padding: 12px 32px; font-size: 2.2rem; font-weight: 800; letter-spacing: 6px; color: #0284c7;">
            ${escapeHtml(otp)}
          </span>
        </div>
        <p style="color: #64748b; font-size: 0.85rem; line-height: 1.5;">
          ⏱️ This OTP code is valid for <strong>10 minutes</strong>. If you did not initiate this sign-in attempt, please report it immediately to Bank Security Oversight.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 16px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        &copy; ${new Date().getFullYear()} Smart Banking PLC Bangladesh. All rights reserved. Confidential System.
      </div>
    </div>
  `;

  return sendEmail({ to: email, subject, html, label: 'Admin 2FA OTP', devOtp: otp });
}

/**
 * Send Password Reset OTP Email (Customer or Admin)
 */
async function sendPasswordResetOTP(email, otp, fullName) {
  const safeName = escapeHtml(fullName || 'Valued User');
  const subject = `🔑 Smart Banking PLC — Password Reset Verification Code`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #0f172a, #0369a1); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem; letter-spacing: 0.5px;">Smart Banking PLC</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Account Password Reset Request</p>
      </div>
      <div style="padding: 32px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem; line-height: 1.5; margin-top: 0;">
          Dear <strong>${safeName}</strong>,
        </p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          We received a request to reset the password for your Smart Banking account (<strong>${escapeHtml(email)}</strong>). Enter the 6-digit verification code below to set a new password:
        </p>
        <div style="margin: 24px 0; text-align: center;">
          <span style="display: inline-block; background: #eff6ff; border: 2px dashed #0284c7; border-radius: 8px; padding: 12px 32px; font-size: 2.2rem; font-weight: 800; letter-spacing: 6px; color: #0284c7;">
            ${escapeHtml(otp)}
          </span>
        </div>
        <p style="color: #dc2626; font-size: 0.85rem; line-height: 1.5; font-weight: 600;">
          ⚠️ Do not share this OTP code with anyone. Bank officers will never ask for your password or OTP.
        </p>
        <p style="color: #64748b; font-size: 0.85rem; line-height: 1.5; margin-bottom: 0;">
          ⏱️ This code expires in <strong>10 minutes</strong>. If you did not request a password reset, you can safely ignore this email.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 16px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        &copy; ${new Date().getFullYear()} Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;

  return sendEmail({ to: email, subject, html, label: 'Password Reset OTP', devOtp: otp });
}

/**
 * Send Security Alert Email when Password is Changed or Reset
 */
async function sendPasswordChangedNotice(email, fullName) {
  const safeName = escapeHtml(fullName || 'Valued User');
  const subject = `🛡️ Smart Banking PLC — Security Alert: Password Updated`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #059669, #047857); padding: 22px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.4rem;">Smart Banking PLC</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.88rem;">Security Notification</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          Your Smart Banking PLC account password was recently updated on <strong>${new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' })} (BST)</strong>.
        </p>
        <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px 16px; margin: 16px 0; font-size: 0.85rem; color: #991b1b;">
          If you did NOT make this change, please contact Smart Banking Security immediately at <strong>16218</strong>.
        </div>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; Digital Banking Security
      </div>
    </div>
  `;

  return sendEmail({ to: email, subject, html, label: 'Password Changed Notice' });
}

/**
 * Send Item Delivery Confirmation Email (Cheque Book / Debit Card)
 */
async function sendDeliveryEmail(email, customerName, itemName, accountNumber) {
  const safeName = escapeHtml(customerName);
  const safeItem = escapeHtml(itemName);
  const safeAcc = escapeHtml(accountNumber);
  const subject = `📦 Smart Banking PLC — Your ${itemName} has been Dispatched/Delivered`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #059669, #047857); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Physical Item Delivery Notice</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">
          Dear <strong>${safeName}</strong>,
        </p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          We are pleased to inform you that your requested <strong>${safeItem}</strong> for Account <code>${safeAcc}</code> has been officially dispatched and delivered.
        </p>
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 14px 18px; margin: 18px 0;">
          <div style="font-weight: 700; color: #15803d; font-size: 0.95rem;">✅ Delivery Details:</div>
          <div style="font-size: 0.88rem; color: #166534; margin-top: 4px;">
            Item: <strong>${safeItem}</strong><br>
            Account: <strong>${safeAcc}</strong><br>
            Delivery Status: <strong>Delivered / Ready for Collection</strong>
          </div>
        </div>
        <p style="color: #64748b; font-size: 0.85rem; line-height: 1.5;">
          Please present your original National ID (NID) at your assigned branch if collecting in person. If you have already received the parcel, you may activate your service via the MySmartBank App or customer portal.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;

  console.log(`[EMAIL DELIVERY SENT] 📦 ${itemName} notice sent to ${email} (Account: ${accountNumber})`);
  return sendEmail({ to: email, subject, html, label: 'Delivery Notice' });
}

/**
 * Send Card Ready for Pickup Email (branch pickup notification)
 */
async function sendCardReadyEmail(email, customerName, accountNumber, cardType = 'Debit Card') {
  const safeName = escapeHtml(customerName);
  const safeAcc = escapeHtml(accountNumber);
  const safeType = escapeHtml(cardType);
  const subject = `🃏 Smart Banking PLC — Your ${cardType} is Ready for Pickup`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #1e40af, #1d4ed8); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Card Issuance Notice</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          We are pleased to inform you that your <strong>${safeType}</strong> for account <code>${safeAcc}</code> has been prepared and is now <strong>ready for pickup</strong> at your nearest branch.
        </p>
        <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
          <div style="font-weight: 700; color: #1d4ed8; font-size: 0.95rem;">📋 Pickup Instructions:</div>
          <ul style="font-size: 0.88rem; color: #1e40af; margin: 8px 0 0 0; padding-left: 20px; line-height: 1.8;">
            <li>Bring your original <strong>National ID (NID)</strong> card</li>
            <li>Visit any <strong>Smart Banking PLC Branch</strong> near you</li>
            <li>Mention your Account Number: <strong>${safeAcc}</strong></li>
            <li>Collection hours: <strong>Sunday–Thursday, 10 AM – 4 PM</strong></li>
          </ul>
        </div>
        <p style="color: #64748b; font-size: 0.85rem; line-height: 1.5;">
          Please collect your card within <strong>30 days</strong>. If you have any questions, contact our helpline at <strong>16218</strong>.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  console.log(`[EMAIL CARD READY] 🃏 ${cardType} ready notice sent to ${email}`);
  return sendEmail({ to: email, subject, html, label: 'Card Ready' });
}

/**
 * Send Cheque Book Ready for Pickup Email
 */
async function sendChequeBookReadyEmail(email, customerName, accountNumber, leaves = 10) {
  const safeName = escapeHtml(customerName);
  const safeAcc = escapeHtml(accountNumber);
  const subject = `📒 Smart Banking PLC — Your Cheque Book (${leaves} leaves) is Ready for Pickup`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #065f46, #047857); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Cheque Book Issuance Notice</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          Your <strong>Cheque Book (${leaves} leaves)</strong> for account <code>${safeAcc}</code> is now <strong>ready for pickup</strong> at your branch.
        </p>
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
          <div style="font-weight: 700; color: #15803d; font-size: 0.95rem;">📋 Cheque Book Details:</div>
          <div style="font-size: 0.88rem; color: #166534; margin-top: 6px; line-height: 1.8;">
            Account Number: <strong>${safeAcc}</strong><br>
            Number of Leaves: <strong>${leaves}</strong><br>
            Status: <strong>Ready at Branch</strong>
          </div>
        </div>
        <div style="background: #fefce8; border: 1px solid #fde68a; border-radius: 8px; padding: 14px 18px; margin: 16px 0;">
          <div style="font-weight: 700; color: #92400e; font-size: 0.88rem;">⚠️ Pickup Requirements:</div>
          <ul style="font-size: 0.85rem; color: #78350f; margin: 6px 0 0 0; padding-left: 18px; line-height: 1.8;">
            <li>Original <strong>National ID (NID)</strong> mandatory</li>
            <li>Collect within <strong>30 days</strong></li>
            <li>Branch hours: Sun–Thu, 10 AM – 4 PM</li>
          </ul>
        </div>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  console.log(`[EMAIL CHEQUE READY] 📒 Cheque Book (${leaves}L) notice sent to ${email}`);
  return sendEmail({ to: email, subject, html, label: 'Cheque Book Ready' });
}

/**
 * Send Card Delivered / Collected Confirmation Email
 */
async function sendCardDeliveredEmail(email, customerName, maskedCardNumber, accountNumber, cardType = 'Debit Card') {
  const safeName = escapeHtml(customerName);
  const safeAcc = escapeHtml(accountNumber);
  const safeCard = escapeHtml(maskedCardNumber || 'XXXX XXXX XXXX XXXX');
  const subject = `✅ Smart Banking PLC — Your ${cardType} Has Been Delivered`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #1e40af, #1d4ed8); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Card Delivery Confirmation</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          Congratulations! Your <strong>${cardType}</strong> has been successfully collected/delivered. You can now log in to your <strong>Smart Banking Customer Portal</strong> to view your card number and click <strong>Activate Card</strong> before first use.
        </p>
        <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
          <div style="font-weight: 700; color: #1d4ed8; font-size: 0.95rem;">🃏 Card Details:</div>
          <div style="font-size: 0.88rem; color: #1e40af; margin-top: 6px; line-height: 1.8;">
            Card Number: <strong>${safeCard}</strong><br>
            Account Number: <strong>${safeAcc}</strong><br>
            Delivery Status: <strong style="color: #15803d;">✅ Delivered (Ready to Activate in Portal)</strong>
          </div>
        </div>
        <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px 18px; margin: 16px 0;">
          <div style="font-weight: 700; color: #991b1b; font-size: 0.88rem;">🔐 Security Reminder:</div>
          <ul style="font-size: 0.85rem; color: #7f1d1d; margin: 6px 0 0 0; padding-left: 18px; line-height: 1.8;">
            <li>Activate your card anytime from the Customer Portal dashboard or profile</li>
            <li>Never share your card PIN, CVV, or OTP with anyone</li>
            <li>You can instantly block your card from the portal if lost or stolen</li>
            <li>24/7 Helpline for card issues: <strong>16218</strong></li>
          </ul>
        </div>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  console.log(`[EMAIL CARD DELIVERED] ✅ ${cardType} delivered notice sent to ${email}`);
  return sendEmail({ to: email, subject, html, label: 'Card Delivered' });
}

/**
 * Send Card Activated Confirmation Email (by customer in portal or admin after block)
 */
async function sendCardActivatedEmail(email, customerName, maskedCardNumber, accountNumber, byAdmin = false) {
  const safeName = escapeHtml(customerName);
  const safeAcc = escapeHtml(accountNumber);
  const safeCard = escapeHtml(maskedCardNumber || 'XXXX XXXX XXXX XXXX');
  const subject = `🟢 Smart Banking PLC — Your Debit Card is Now Active`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #059669, #047857); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Card Activation Confirmed</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          ${byAdmin
            ? 'Following your service request, a Smart Banking officer has verified and <strong>re-activated</strong> your Debit Card.'
            : 'Your Debit Card has been successfully <strong>activated</strong> via your Customer Portal.'}
          Your card is now ready for POS, ATM, and online payments.
        </p>
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
          <div style="font-weight: 700; color: #15803d; font-size: 0.95rem;">🃏 Card Status:</div>
          <div style="font-size: 0.88rem; color: #166534; margin-top: 6px; line-height: 1.8;">
            Card Number: <strong>${safeCard}</strong><br>
            Account Number: <strong>${safeAcc}</strong><br>
            Status: <strong>🟢 Active</strong>
          </div>
        </div>
        <p style="color: #64748b; font-size: 0.85rem; line-height: 1.5;">
          If you did not authorize this activation or notice suspicious activity, immediately block your card in the portal or call <strong>16218</strong>.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  console.log(`[EMAIL CARD ACTIVATED] 🟢 Card activation notice sent to ${email}`);
  return sendEmail({ to: email, subject, html, label: 'Card Activated' });
}

/**
 * Send Cheque Book Delivered / Collected Confirmation Email
 */
async function sendChequeBookDeliveredEmail(email, customerName, accountNumber, leaves = 10) {
  const safeName = escapeHtml(customerName);
  const safeAcc = escapeHtml(accountNumber);
  const subject = `✅ Smart Banking PLC — Your Cheque Book Has Been Collected`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #065f46, #047857); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Cheque Book Collection Confirmed</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          Your <strong>Cheque Book (${leaves} leaves)</strong> for account <code>${safeAcc}</code> has been successfully <strong>collected</strong>.
        </p>
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
          <div style="font-weight: 700; color: #15803d; font-size: 0.95rem;">📒 Cheque Book Details:</div>
          <div style="font-size: 0.88rem; color: #166534; margin-top: 6px; line-height: 1.8;">
            Account Number: <strong>${safeAcc}</strong><br>
            Leaves Issued: <strong>${leaves}</strong><br>
            Status: <strong>Delivered ✅</strong>
          </div>
        </div>
        <p style="color: #64748b; font-size: 0.85rem; line-height: 1.5;">
          Please keep your cheque book in a secure place. For additional cheque books, you may submit a request via the Smart Banking portal (fee: BDT 345). Helpline: <strong>16218</strong>.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  console.log(`[EMAIL CHEQUE DELIVERED] ✅ Cheque Book (${leaves}L) delivered notice sent to ${email}`);
  return sendEmail({ to: email, subject, html, label: 'Cheque Book Delivered' });
}

/**
 * Send Card Re-issue Notice Email (Exact Same Card Number, New Security CVC)
 */
async function sendCardReplacedEmail(email, customerName, maskedCardNumber, accountNumber, sameCardPreserved = true) {
  const safeName = escapeHtml(customerName);
  const safeAcc = escapeHtml(accountNumber);
  const safeCard = escapeHtml(maskedCardNumber || 'XXXX XXXX XXXX XXXX');
  const subject = `🔄 Smart Banking PLC — Your Re-issued Debit Card is Ready`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #7c3aed, #6d28d9); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Debit Card Re-issue Notice (Same Card Number, New CVC)</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          Your Debit Card re-issue request has been processed and is <strong>queued for branch pickup</strong>.
          ${sameCardPreserved
            ? 'Your <strong>exact 16-digit Card Number remains unchanged</strong>, and a <strong>new security CVC</strong> has been issued for safety.'
            : 'Your Debit Card has been issued and is ready for pickup.'}
        </p>
        <div style="background: #f5f3ff; border: 1px solid #ddd6fe; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
          <div style="font-weight: 700; color: #6d28d9; font-size: 0.95rem;">🃏 Re-issued Card Details:</div>
          <div style="font-size: 0.88rem; color: #5b21b6; margin-top: 6px; line-height: 1.8;">
            Card Number: <strong>${safeCard}</strong> (${sameCardPreserved ? 'Same Number Preserved' : 'Issued'})<br>
            Security CVC: <strong>Updated (view in Customer Portal after delivery)</strong><br>
            Account Number: <strong>${safeAcc}</strong><br>
            Status: <strong>Pending Pickup at Branch</strong>
          </div>
        </div>
        <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px 18px; margin: 16px 0;">
          <div style="font-weight: 700; color: #991b1b; font-size: 0.88rem;">⚠️ Important:</div>
          <ul style="font-size: 0.85rem; color: #7f1d1d; margin: 6px 0 0 0; padding-left: 18px; line-height: 1.8;">
            <li>Your previous CVC is <strong>permanently deactivated</strong></li>
            <li>Bring your NID to collect the re-issued card from any branch</li>
            <li>Activate it in your Customer Portal after delivery to view your new CVC</li>
          </ul>
        </div>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  console.log(`[EMAIL CARD RE-ISSUED] 🔄 Re-issued card notice sent to ${email}`);
  return sendEmail({ to: email, subject, html, label: 'Card Re-issued' });
}

/**
 * Send 5-Year Card Renewal Notice Email (Exact Same Card Number, New Security CVC, +5 Years Validity)
 */
async function sendCardRenewedEmail(email, customerName, maskedCardNumber, accountNumber, newExpiryDate) {
  const safeName = escapeHtml(customerName);
  const safeAcc = escapeHtml(accountNumber);
  const safeCard = escapeHtml(maskedCardNumber || 'XXXX XXXX XXXX XXXX');
  const safeExp = escapeHtml(newExpiryDate || '5 Years');
  const subject = `🔁 Smart Banking PLC — Your 5-Year Debit Card Renewal is Ready`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #0284c7, #1e40af); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">5-Year Debit Card Renewal Confirmation</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          Your Debit Card has been <strong>renewed for another 5 years</strong>. Your <strong>16-digit Card Number remains identical</strong>, with an updated expiry date and a fresh security CVC.
        </p>
        <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
          <div style="font-weight: 700; color: #1d4ed8; font-size: 0.95rem;">🔁 Renewed Card Details:</div>
          <div style="font-size: 0.88rem; color: #1e3a8a; margin-top: 6px; line-height: 1.8;">
            Card Number: <strong>${safeCard}</strong> (Same Number Preserved)<br>
            New Valid Thru: <strong>${safeExp} (+5 Years)</strong><br>
            Security CVC: <strong>Updated (view in Customer Portal after delivery)</strong><br>
            Account Number: <strong>${safeAcc}</strong>
          </div>
        </div>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  console.log(`[EMAIL CARD RENEWED] 🔁 Card renewal notice sent to ${email}`);
  return sendEmail({ to: email, subject, html, label: 'Card Renewed' });
}

/**
 * Send Card Security Alert (blocked by customer)
 */
async function sendCardBlockedAlert(email, customerName, maskedCardNumber, accountNumber) {
  const safeName = escapeHtml(customerName);
  const safeAcc = escapeHtml(accountNumber);
  const safeCard = escapeHtml(maskedCardNumber || 'XXXX XXXX XXXX XXXX');
  const subject = `🔒 Smart Banking PLC — Your Card Has Been Blocked`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #dc2626, #b91c1c); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Card Security Alert</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          Your card ending in <strong>${safeCard.slice(-9)}</strong> for account <code>${safeAcc}</code> has been <strong style="color:#dc2626;">blocked</strong> as per your request.
        </p>
        <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
          <div style="font-weight: 700; color: #991b1b; font-size: 0.95rem;">🔒 Card Blocked:</div>
          <div style="font-size: 0.88rem; color: #7f1d1d; margin-top: 6px; line-height: 1.8;">
            Card: <strong>${safeCard}</strong><br>
            Account: <strong>${safeAcc}</strong><br>
            Status: <strong>Blocked</strong>
          </div>
        </div>
        <p style="color: #64748b; font-size: 0.85rem; line-height: 1.5;">
          If you did NOT request this block, contact us immediately at <strong>16218</strong>. To reactivate your card, submit a service request via the customer portal.
        </p>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  console.log(`[EMAIL CARD BLOCKED] 🔒 Card block alert sent to ${email}`);
  return sendEmail({ to: email, subject, html, label: 'Card Blocked Alert' });
}

/**
 * Send KYC Verification Decision Email (Approved / Rejected / Docs Required)
 */
async function sendKycDecisionEmail(email, customerName, decision, accountNumber, remarks = '') {
  const safeName = escapeHtml(customerName);
  const safeAcc = escapeHtml(accountNumber);
  const safeRemarks = escapeHtml(remarks);

  const isApprove = decision === 'APPROVE';
  const isDocs = decision === 'REQUEST_DOCS';
  const gradient = isApprove ? '#059669, #047857' : (isDocs ? '#d97706, #b45309' : '#dc2626, #b91c1c');
  const subject = isApprove
    ? `✅ Smart Banking PLC — Your KYC & Account (${accountNumber}) Are Now Active`
    : (isDocs
      ? `⚠️ Smart Banking PLC — Additional KYC Documents Required`
      : `❌ Smart Banking PLC — KYC Verification Update`);

  const bodyText = isApprove
    ? `Congratulations! Your KYC documents for account <code>${safeAcc}</code> have been verified and <strong>Approved</strong>. Fund transfers, full digital banking, and your starter <strong>10-leaf Cheque Book &amp; Debit Card</strong> issuance are now unlocked.`
    : (isDocs
      ? `Our KYC officer requires additional or clearer documents for account <code>${safeAcc}</code>. <strong>Remarks:</strong> ${safeRemarks || 'Please re-upload legible KYC files.'}`
      : `Unfortunately, your KYC verification for account <code>${safeAcc}</code> was not approved. <strong>Reason:</strong> ${safeRemarks || 'Document verification mismatch.'}`);

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, ${gradient}); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">e-KYC Verification Notice</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">${bodyText}</p>
        ${!isApprove ? `<p style="color: #64748b; font-size: 0.85rem; margin-top: 14px;">Please log in to your Customer Portal &rarr; <strong>My KYC &amp; Docs</strong> to re-upload clear documents.</p>` : ''}
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  return sendEmail({ to: email, subject, html, label: `KYC ${decision}` });
}

/**
 * Send Deposit Verification Email (Approved / Rejected)
 */
async function sendDepositDecisionEmail(email, customerName, depositNumber, amount, status, newBalance = null, remarks = '') {
  const safeName = escapeHtml(customerName);
  const safeRef = escapeHtml(depositNumber);
  const safeRemarks = escapeHtml(remarks);
  const isApproved = status === 'Approved';
  const fmtAmt = parseFloat(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const subject = isApproved
    ? `✅ Smart Banking PLC — Deposit BDT ${fmtAmt} Credited (${depositNumber})`
    : `❌ Smart Banking PLC — Deposit Request ${depositNumber} Rejected`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, ${isApproved ? '#059669, #047857' : '#dc2626, #b91c1c'}); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Deposit Verification Update</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          ${isApproved
            ? `Your deposit request <strong>${safeRef}</strong> of <strong>BDT ${fmtAmt}</strong> has been verified and credited to your account.${newBalance !== null ? ` Your updated balance is <strong>BDT ${parseFloat(newBalance).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>.` : ''}`
            : `Your deposit request <strong>${safeRef}</strong> of <strong>BDT ${fmtAmt}</strong> was rejected by bank verification officers. Reason: <strong>${safeRemarks || 'Invalid or unmatched deposit slip.'}</strong>`}
        </p>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  return sendEmail({ to: email, subject, html, label: `Deposit ${status}` });
}

/**
 * Send Inter-Bank Transfer Confirmation Email
 */
async function sendInterbankTransferEmail(email, customerName, { amount, fee, bankName, targetAccount, recipientName, channel, txRef, newBalance }) {
  const safeName = escapeHtml(customerName);
  const fmtAmt = parseFloat(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtBal = parseFloat(newBalance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const subject = `🌐 Smart Banking PLC — Inter-Bank Transfer BDT ${fmtAmt} (${channel})`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #0284c7, #1d4ed8); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC Bangladesh</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Inter-Bank Clearing Advice (${escapeHtml(channel)})</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">Dear <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          Your inter-bank transfer via <strong>${escapeHtml(channel)}</strong> has been processed:
        </p>
        <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 14px 18px; margin: 16px 0; font-size: 0.88rem; color: #0c4a6e; line-height: 1.8;">
          Reference: <strong>${escapeHtml(txRef)}</strong><br>
          Recipient Bank: <strong>${escapeHtml(bankName)}</strong><br>
          Recipient A/C: <strong>${escapeHtml(targetAccount)}</strong> (${escapeHtml(recipientName)})<br>
          Transfer Amount: <strong>BDT ${fmtAmt}</strong>${parseFloat(fee || 0) > 0 ? ` (Clearing Fee: BDT ${parseFloat(fee).toFixed(2)})` : ' (Fee: FREE)'}<br>
          Updated Balance: <strong>BDT ${fmtBal}</strong>
        </div>
      </div>
      <div style="background: #f8fafc; padding: 14px; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
        Smart Banking PLC Bangladesh &bull; 24/7 Helpline: 16218
      </div>
    </div>
  `;
  return sendEmail({ to: email, subject, html, label: 'Inter-Bank Transfer Notice' });
}

module.exports = {
  sendAdminLoginOTP,
  sendPasswordResetOTP,
  sendPasswordChangedNotice,
  sendDeliveryEmail,
  sendCardReadyEmail,
  sendChequeBookReadyEmail,
  sendCardDeliveredEmail,
  sendCardActivatedEmail,
  sendChequeBookDeliveredEmail,
  sendCardReplacedEmail,
  sendCardRenewedEmail,
  sendCardBlockedAlert,
  sendKycDecisionEmail,
  sendDepositDecisionEmail,
  sendInterbankTransferEmail,
};
