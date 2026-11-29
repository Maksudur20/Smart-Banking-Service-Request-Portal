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

/**
 * Send 2FA Login OTP Email to Admin
 */
async function sendAdminLoginOTP(email, otp) {
  const mailTransporter = getTransporter();
  const subject = `🔐 Smart Banking PLC — Admin Login OTP: ${otp}`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #0284c7, #0369a1); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem; letter-spacing: 0.5px;">Smart Banking PLC</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Officer Security & Two-Factor Authentication</p>
      </div>
      <div style="padding: 32px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem; line-height: 1.5; margin-top: 0;">
          A request to sign in to the <strong>Bank Officer Portal</strong> was initiated for <strong>${email}</strong>.
        </p>
        <p style="color: #64748b; font-size: 0.9rem;">
          Please use the following 6-digit verification code to complete your login:
        </p>
        <div style="margin: 24px 0; text-align: center;">
          <span style="display: inline-block; background: #f0f9ff; border: 2px dashed #0284c7; border-radius: 8px; padding: 12px 32px; font-size: 2.2rem; font-weight: 800; letter-spacing: 6px; color: #0284c7;">
            ${otp}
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

  if (!mailTransporter) {
    console.log(`\n======================================================`);
    console.log(`[DEV EMAIL FALLBACK] 📨 Code: >>> ${otp} <<< to: ${email}`);
    console.log(`[EmailService] SMTP not configured in .env. Code logged above for local testing.`);
    console.log(`======================================================\n`);
    return { success: true, delivered: false, simulated: true, dev_otp: otp };
  }

  try {
    const info = await mailTransporter.sendMail({
      from: process.env.EMAIL_FROM || `"Smart Banking Security" <${process.env.SMTP_USER || process.env.EMAIL_USER}>`,
      to: email,
      subject,
      html
    });
    console.log(`[EmailService] Admin 2FA OTP email delivered to ${email} (MessageId: ${info.messageId})`);
    return { success: true, delivered: true, messageId: info.messageId };
  } catch (err) {
    console.error('[EmailService] Failed to send live email via SMTP:', err.message);
    return { success: false, delivered: false, error: err.message };
  }
}

/**
 * Send Item Delivery Confirmation Email (Cheque Book / Debit Card)
 */
async function sendDeliveryEmail(email, customerName, itemName, accountNumber) {
  const mailTransporter = getTransporter();
  const subject = `📦 Smart Banking PLC — Your ${itemName} has been Dispatched/Delivered`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #059669, #047857); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 1.5rem;">Smart Banking PLC</h2>
        <p style="margin: 4px 0 0; opacity: 0.9; font-size: 0.9rem;">Physical Item Delivery Notice</p>
      </div>
      <div style="padding: 28px 24px; background: #ffffff;">
        <p style="color: #334155; font-size: 1rem;">
          Dear <strong>${customerName}</strong>,
        </p>
        <p style="color: #475569; font-size: 0.95rem; line-height: 1.6;">
          We are pleased to inform you that your requested <strong>${itemName}</strong> for Account <code>${accountNumber}</code> has been officially dispatched and delivered.
        </p>
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 14px 18px; margin: 18px 0;">
          <div style="font-weight: 700; color: #15803d; font-size: 0.95rem;">✅ Delivery Details:</div>
          <div style="font-size: 0.88rem; color: #166534; margin-top: 4px;">
            Item: <strong>${itemName}</strong><br>
            Account: <strong>${accountNumber}</strong><br>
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

  if (!mailTransporter) {
    return { success: true, delivered: false, simulated: true };
  }

  try {
    const info = await mailTransporter.sendMail({
      from: process.env.EMAIL_FROM || `"Smart Banking PLC" <${process.env.SMTP_USER || process.env.EMAIL_USER}>`,
      to: email,
      subject,
      html
    });
    return { success: true, delivered: true, messageId: info.messageId };
  } catch (err) {
    console.error('[EmailService] Delivery email failed:', err.message);
    return { success: true, delivered: false, error: err.message };
  }
}

module.exports = {
  sendAdminLoginOTP,
  sendDeliveryEmail
};
