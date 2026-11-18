BEGIN;

CREATE TABLE alembic_version (
    version_num VARCHAR(32) NOT NULL, 
    CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);

-- Running upgrade  -> 0001

CREATE TABLE ai_requests (
    id VARCHAR(36) NOT NULL, 
    owner VARCHAR(64) NOT NULL, 
    operation_id VARCHAR(36) NOT NULL, 
    payload_hash VARCHAR(64) NOT NULL, 
    kind VARCHAR(30) NOT NULL, 
    state VARCHAR(20) NOT NULL, 
    prompt_version VARCHAR(40) NOT NULL, 
    result JSON, 
    acked BOOLEAN NOT NULL, 
    PRIMARY KEY (id), 
    UNIQUE (owner, operation_id), 
    CHECK (state IN ('queued','succeeded','cancelled'))
);

INSERT INTO alembic_version (version_num) VALUES ('0001') RETURNING alembic_version.version_num;

COMMIT;

