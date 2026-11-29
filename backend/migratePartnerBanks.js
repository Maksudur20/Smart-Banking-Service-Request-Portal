const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const db = require('./src/config/database');

async function migratePartnerBanks() {
  const client = await db.getClient();
  try {
    console.log('Running Partner Bank & Inter-Bank schema migration...');
    await client.query('BEGIN');

    // 1. Update real_transactions_type_check to allow Interbank_Out & Interbank_In
    await client.query(`ALTER TABLE real_transactions DROP CONSTRAINT IF EXISTS real_transactions_type_check`);
    await client.query(`
      ALTER TABLE real_transactions ADD CONSTRAINT real_transactions_type_check CHECK (
        type IN ('Deposit', 'Transfer_In', 'Transfer_Out', 'Interbank_In', 'Interbank_Out', 'Fee', 'Refund', 'Withdrawal', 'DEBIT')
      );
    `);

    // 2. Partner / External Banks catalogue
    await client.query(`
      CREATE TABLE IF NOT EXISTS external_banks (
        id SERIAL PRIMARY KEY,
        bank_code VARCHAR(30) NOT NULL UNIQUE,
        bank_name VARCHAR(150) NOT NULL,
        routing_number VARCHAR(30) NOT NULL,
        swift_code VARCHAR(20),
        theme_color VARCHAR(20) NOT NULL DEFAULT '#0f172a',
        supported_channels VARCHAR(100) NOT NULL DEFAULT 'NPSB,BEFTN,RTGS',
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 3. Partner / External Bank Customer Accounts (for Other Bank Demo Portal)
    await client.query(`
      CREATE TABLE IF NOT EXISTS external_bank_accounts (
        id SERIAL PRIMARY KEY,
        bank_code VARCHAR(30) NOT NULL REFERENCES external_banks(bank_code) ON DELETE CASCADE,
        account_number VARCHAR(40) NOT NULL,
        account_holder_name VARCHAR(150) NOT NULL,
        branch_name VARCHAR(120) NOT NULL DEFAULT 'Dhaka Principal Branch',
        account_type VARCHAR(60) NOT NULL DEFAULT 'Savings Account',
        balance NUMERIC(14, 2) NOT NULL DEFAULT 25000.00,
        status VARCHAR(30) NOT NULL DEFAULT 'Active',
        is_seed BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_external_bank_account UNIQUE (bank_code, account_number)
      );
      CREATE INDEX IF NOT EXISTS idx_ext_acc_bank ON external_bank_accounts(bank_code);
    `);

    // 4. Inter-Bank & External Bank Transactions Clearing Ledger
    await client.query(`
      CREATE TABLE IF NOT EXISTS external_bank_transactions (
        id SERIAL PRIMARY KEY,
        tx_ref VARCHAR(60) NOT NULL UNIQUE,
        channel VARCHAR(30) NOT NULL,
        from_bank_code VARCHAR(30) NOT NULL,
        from_bank_name VARCHAR(150) NOT NULL,
        from_account_number VARCHAR(40) NOT NULL,
        from_holder_name VARCHAR(150) NOT NULL,
        to_bank_code VARCHAR(30) NOT NULL,
        to_bank_name VARCHAR(150) NOT NULL,
        to_account_number VARCHAR(40) NOT NULL,
        to_holder_name VARCHAR(150) NOT NULL,
        amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
        fee_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
        note TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'Completed',
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_ext_tx_from ON external_bank_transactions(from_bank_code, from_account_number);
      CREATE INDEX IF NOT EXISTS idx_ext_tx_to ON external_bank_transactions(to_bank_code, to_account_number);
    `);

    // 5. Seed 6 Bangladeshi Partner Banks
    const banks = [
      ['DBBL', 'Dutch-Bangla Bank PLC', '090261724', 'DBBLBDDH', '#0056a3'],
      ['BRAC', 'BRAC Bank PLC', '060260431', 'BRAKBDDH', '#0072bc'],
      ['IBBL', 'Islami Bank Bangladesh PLC', '125261905', 'IBBLBDDH', '#006a4e'],
      ['SONALI', 'Sonali Bank PLC', '200264123', 'BSONBDDH', '#b45309'],
      ['CITY', 'The City Bank PLC', '225261729', 'CIBLBDDH', '#b91c1c'],
      ['EBL', 'Eastern Bank PLC', '095261720', 'EBLDBDDH', '#0f766e'],
    ];

    for (const [code, name, routing, swift, color] of banks) {
      await client.query(
        `INSERT INTO external_banks (bank_code, bank_name, routing_number, swift_code, theme_color)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (bank_code) DO UPDATE
         SET bank_name = EXCLUDED.bank_name,
             routing_number = EXCLUDED.routing_number,
             swift_code = EXCLUDED.swift_code,
             theme_color = EXCLUDED.theme_color`,
        [code, name, routing, swift, color]
      );
    }

    // 6. Seed realistic Partner Bank customer accounts (2 per bank)
    const accounts = [
      ['DBBL', '1011050045821', 'Nusrat Jahan Mim', 'Motijheel Main Branch', 'Savings Account', 75000.00],
      ['DBBL', '1011050089310', 'Karim Enterprise', 'Dhanmondi Branch', 'Current Account', 150000.00],
      ['BRAC', '1501204488001', 'Mahmudul Hasan', 'Gulshan Avenue Branch', 'Savings Account', 60000.00],
      ['BRAC', '1501209911442', 'Tasnim Akter', 'Uttara Jasimuddin Branch', 'Salary Account', 45000.00],
      ['IBBL', '2050102030405', 'Abdul Karim Chowdhury', 'Nawabpur Road Branch', 'Mudaraba Savings', 95000.00],
      ['IBBL', '2050109876543', 'Farhana Yasmin', 'Mirpur-10 Branch', 'Mudaraba Savings', 52000.00],
      ['SONALI', '0102500412345', 'Kamrul Islam Bhuiyan', 'Local Office Motijheel', 'Savings Account', 80000.00],
      ['SONALI', '0102500987612', 'Rokeya Begum', 'Farmgate Branch', 'Savings Account', 40000.00],
      ['CITY', '1402233445501', 'Zahin Chowdhury', 'Banani Branch', 'CityMax Savings', 120000.00],
      ['CITY', '1402233998812', 'Sadia Afrin', 'Kawran Bazar Branch', 'Savings Account', 55000.00],
      ['EBL', '1041060211900', 'Faisal Ahmed Khan', 'Gulshan Circle-1', 'EBL Classic Savings', 88000.00],
      ['EBL', '1041060774321', 'Sabina Yasmin', 'Mohakhali Branch', 'Savings Account', 64000.00],
    ];

    for (const [bankCode, accNo, holder, branch, accType, bal] of accounts) {
      await client.query(
        `INSERT INTO external_bank_accounts (bank_code, account_number, account_holder_name, branch_name, account_type, balance, status, is_seed)
         VALUES ($1, $2, $3, $4, $5, $6, 'Active', TRUE)
         ON CONFLICT (bank_code, account_number) DO NOTHING`,
        [bankCode, accNo, holder, branch, accType, bal]
      );
    }

    await client.query('COMMIT');
    console.log('✅ Partner Banks & Inter-Bank schema + seed accounts created successfully!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Migration failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    process.exit(0);
  }
}

migratePartnerBanks();
