const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const db = require('./src/config/database');

async function migrate() {
  const client = await db.getClient();
  try {
    console.log('Running comprehensive Card & Cheque Book schema migration...');
    await client.query('BEGIN');

    // 1. Customers table columns for card & cheque book lifecycle
    await client.query(`
      ALTER TABLE customers
        ADD COLUMN IF NOT EXISTS card_number VARCHAR(25),
        ADD COLUMN IF NOT EXISTS card_cvc VARCHAR(4),
        ADD COLUMN IF NOT EXISTS card_pin_hash TEXT,
        ADD COLUMN IF NOT EXISTS card_status VARCHAR(30) DEFAULT 'Not Issued',
        ADD COLUMN IF NOT EXISTS card_expiry_date DATE,
        ADD COLUMN IF NOT EXISTS card_issued_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS card_annual_fee_last_charged_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS card_annual_fee_years_paid INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS card_annual_fee_hold BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS card_renewal_count INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS card_ready_email_sent BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS card_delivered_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS cheque_book_number VARCHAR(40),
        ADD COLUMN IF NOT EXISTS cheque_book_leaves_remaining INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS cheque_book_status VARCHAR(30) DEFAULT 'Not Issued',
        ADD COLUMN IF NOT EXISTS cheque_ready_email_sent BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS cheque_book_delivered_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS initial_card_issued BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS initial_cheque_book_issued BOOLEAN DEFAULT FALSE;
    `);

    // Backfill card_cvc, card_issued_at, and 5-year anniversary anchor for existing issued cards
    await client.query(`
      UPDATE customers
      SET card_cvc = COALESCE(card_cvc, LPAD(((FLOOR(RANDOM() * 900) + 100)::INT)::TEXT, 3, '0')),
          card_issued_at = COALESCE(card_issued_at, card_delivered_at, created_at),
          card_annual_fee_last_charged_at = COALESCE(card_annual_fee_last_charged_at, card_issued_at, card_delivered_at, created_at),
          card_expiry_date = COALESCE(card_expiry_date, (COALESCE(card_issued_at, created_at) + INTERVAL '5 years')::DATE)
      WHERE card_number IS NOT NULL AND card_status NOT IN ('Not Issued', 'Closed');
    `);
    console.log('✅ customers card (number, CVC, 5-yr validity, yearly fee tracking) & cheque columns ready.');

    // 2. Service requests columns & status check constraint
    await client.query(`
      ALTER TABLE service_requests
        ADD COLUMN IF NOT EXISTS fee_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS requested_leaves INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS includes_card BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS includes_cheque BOOLEAN DEFAULT FALSE;
    `);
    await client.query(`ALTER TABLE service_requests DROP CONSTRAINT IF EXISTS service_requests_status_check`);
    await client.query(`
      ALTER TABLE service_requests ADD CONSTRAINT service_requests_status_check CHECK (
        status IN (
          'Draft', 'Submitted', 'Document Review', 'AI Validation',
          'Pending Admin Review', 'Correction Required', 'Approved',
          'Ready for Pickup', 'Delivered', 'Rejected', 'Completed', 'Cancelled'
        )
      );
    `);
    console.log('✅ service_requests columns & status constraint updated.');

    // 3. real_transactions type check constraint
    await client.query(`ALTER TABLE real_transactions DROP CONSTRAINT IF EXISTS real_transactions_type_check`);
    await client.query(`
      ALTER TABLE real_transactions ADD CONSTRAINT real_transactions_type_check CHECK (
        type IN ('Deposit', 'Transfer_In', 'Transfer_Out', 'Fee', 'Refund', 'Withdrawal', 'DEBIT', 'Card_Purchase', 'Interbank_Out', 'Interbank_In')
      );
    `);
    console.log('✅ real_transactions type constraint updated.');

    // 4. Services catalogue updates & additions
    await client.query(`
      UPDATE services
      SET description = 'Order an additional personalized cheque book after starter 10-leaf book (Fee: BDT 345 deducted from account balance).'
      WHERE service_code = 'CHEQUE_BOOK';
    `);
    await client.query(`
      UPDATE services
      SET name = 'Debit Card Re-issue / Replacement',
          description = 'Request re-issue for a lost, stolen, or damaged card (Fee: BDT 345 deducted from balance). Generates a brand-new 16-digit Card Number and a new security CVC.'
      WHERE service_code = 'CARD_REPLACE';
    `);
    await client.query(`
      INSERT INTO services (service_code, name, description, category, processing_time_days, is_active)
      VALUES
        ('CARD_AND_CHEQUE', 'Card Re-issue & Cheque Book Bundle', 'Request both a Debit Card re-issue (new 16-digit card number & new CVC) and an additional Cheque Book together (Total Fee: BDT 690 deducted from balance).', 'Cards', 3, TRUE),
        ('CARD_ACTIVATE', 'Blocked Card Activation Request', 'Submit a request with comment for bank officer verification to reactivate your blocked Debit Card.', 'Cards', 1, TRUE),
        ('CARD_RENEW', 'Debit Card 5-Year Renewal Request', 'Renew your 5-year validity Debit Card after expiry with a brand-new 16-digit Card Number and a new security CVC, extending validity by +5 years.', 'Cards', 2, TRUE)
      ON CONFLICT (service_code) DO UPDATE
      SET name = EXCLUDED.name,
          description = EXCLUDED.description,
          category = EXCLUDED.category,
          processing_time_days = EXCLUDED.processing_time_days,
          is_active = TRUE;
    `);
    console.log('✅ services catalogue updated with CARD_REPLACE, CARD_AND_CHEQUE, CARD_ACTIVATE, and CARD_RENEW.');

    // 5. Optional doc requirements for card services
    await client.query(`
      INSERT INTO service_document_requirements (service_id, document_type_id, is_required, allowed_extensions, max_size_mb)
      SELECT s.id, 1, FALSE, 'jpg,jpeg,png,pdf', 5.00
      FROM services s WHERE s.service_code IN ('CARD_AND_CHEQUE', 'CARD_ACTIVATE', 'CARD_RENEW')
      ON CONFLICT (service_id, document_type_id) DO NOTHING;
    `);
    await client.query(`
      INSERT INTO service_document_requirements (service_id, document_type_id, is_required, allowed_extensions, max_size_mb)
      SELECT s.id, 7, FALSE, 'jpg,jpeg,png,pdf', 3.00
      FROM services s WHERE s.service_code = 'CARD_AND_CHEQUE'
      ON CONFLICT (service_id, document_type_id) DO NOTHING;
    `);

    await client.query('COMMIT');
    console.log('\n🎉 All schema updates completed successfully!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Migration failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    process.exit(0);
  }
}

migrate();
