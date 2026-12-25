CREATE TABLE IF NOT EXISTS customers (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    tier TEXT NOT NULL CHECK (tier IN ('standard', 'vip'))
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    item_name TEXT NOT NULL,
    amount_inr INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('delivered', 'refunded', 'replacement_created')),
    delivered_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    actor TEXT NOT NULL CHECK (actor IN ('agent', 'human')),
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ops_tickets (
    thread_id TEXT PRIMARY KEY,
    order_id INTEGER,
    user_message TEXT NOT NULL,
    triage_action TEXT,
    amount_inr INTEGER,
    summary TEXT,
    status TEXT NOT NULL CHECK (
        status IN (
            'pending_approval',
            'approved',
            'rejected',
            'denied',
            'needs_info',
            'failed'
        )
    ),
    interrupt_payload JSONB,
    reviewer_note TEXT,
    execution_result TEXT,
    created_by_email TEXT,
    reviewed_by_email TEXT,
    reviewed_by_role TEXT,
    evidence_trace JSONB NOT NULL DEFAULT '[]'::jsonb,
    timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
    idempotency_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_tickets_idempotency_key
    ON ops_tickets (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS idempotency_requests (
    key TEXT PRIMARY KEY,
    user_email TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed')),
    thread_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_users (
    id SERIAL PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('support_agent', 'ops_manager', 'auditor')),
    password_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ops_tickets_status
    ON ops_tickets (status, updated_at DESC);

INSERT INTO customers (name, email, tier) VALUES
    ('Aarav Sharma', 'aarav@example.com', 'standard'),
    ('Priya Nair', 'priya@example.com', 'vip'),
    ('Rohan Verma', 'rohan@example.com', 'standard')
ON CONFLICT (email) DO NOTHING;

INSERT INTO orders (id, customer_id, item_name, amount_inr, status, delivered_at) VALUES
    (4821, 1, 'Mechanical Keyboard K2', 3200, 'delivered', NOW() - INTERVAL '3 days'),
    (4822, 1, 'USB-C Docking Station', 1800, 'delivered', NOW() - INTERVAL '12 days'),
    (4823, 2, 'Noise Cancelling Headphones', 4500, 'delivered', NOW() - INTERVAL '10 days'),
    (4824, 3, '27-inch 4K Monitor', 18500, 'delivered', NOW() - INTERVAL '2 days')
ON CONFLICT (id) DO NOTHING;
