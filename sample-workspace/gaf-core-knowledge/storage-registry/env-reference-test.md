# Environment Reference - Test Environment

**TEMPLATE:** Required environment variables and access methods for each storage node in `storage-map.yaml` for the **test environment**. Customize env var names to match your project's `storage-map.yaml` (e.g. `host_env_var`, `bucket_env_var`). Set these in the test environment where automations and agents run; never hard-code values in code or in this repo. When an automation runs locally, a git-ignored config file can hold them instead (see `docs/3-phase-process.md`).

---

## relational_db (PostgreSQL) - Test

| Env var | Required | Description |
|---------|----------|-------------|
| `DB_HOST_TEST` | Yes | Test database host (from storage-map `host_env_var`). |
| `DB_PORT_TEST` | Yes | Port (e.g. `5432`). |
| `DB_NAME_TEST` | Yes | Test database name. |
| `DB_USER_TEST` | Yes | Test database user. |
| `DB_PASSWORD_TEST` | Yes | Test database password (or use IAM/secret manager; inject as env). |

**access_method `SQL_CLIENT`:** Use a PostgreSQL client (e.g. `psycopg2`, `pg`, `sqlalchemy`) to run SQL. Connect using the env vars above. Only query tables listed in storage-map `tables` for this node.

---

## object_store (S3-compatible) - Test

| Env var | Required | Description |
|---------|----------|-------------|
| `S3_BUCKET_NAME_TEST` | Yes | Test bucket name (from storage-map `bucket_env_var`). |
| `AWS_ACCESS_KEY_ID_TEST` | Yes* | Access key for S3 test bucket. *Omit if using IAM role. |
| `AWS_SECRET_ACCESS_KEY_TEST` | Yes* | Secret key for S3 test bucket. *Omit if using IAM role. |
| `AWS_REGION_TEST` | No | Region (storage-map may set `region`; override with this if needed). |

**access_method `BOTO3`:** Use the AWS SDK (e.g. boto3 in Python) with the test bucket and credentials above. Paths follow `object_prefix` entities in `data-dictionary.yaml` (e.g. `products/{category}/{sku}/`).

---

## vector_store (Pinecone) - Test

| Env var | Required | Description |
|---------|----------|-------------|
| `PINECONE_API_KEY_TEST` | Yes | API key for Pinecone test environment. |
| `PINECONE_ENV_TEST` or `PINECONE_HOST_TEST` | Yes | Test environment or host (e.g. `us-east1-gcp` or full host URL). |

**access_method `VECTOR_API`:** Use the Pinecone client. Index name and dimension come from storage-map (`index_name`, `dimension`). Metadata must match `vector_namespace` entities in `storage-registry/data-dictionary.yaml` (`vector_config`: required_metadata_fields, document_types). Embedding dimension must match storage-map (e.g. 1536 for `text-embedding-3-small`).

---

## cache_layer (Redis) - Test

| Env var | Required | Description |
|---------|----------|-------------|
| `REDIS_URL_TEST` or `REDIS_HOST_TEST` | Yes | Test Redis URL (e.g. `redis://localhost:6379`) or host. |
| `REDIS_PORT_TEST` | No | Port if not in URL (default 6379). |
| `REDIS_PASSWORD_TEST` | No | Password if required. |

**access_method `KEY_VALUE`:** Use a Redis client. Key patterns and TTLs are defined by `cache_patterns` entities in `storage-registry/data-dictionary.yaml`.

---

## Customization

If you add or rename storage nodes, use `node scripts/register-storage-node.js` for `storage-map.yaml`, then add the corresponding env vars and access_method meaning here (this file is human-edited). Keep env var names in sync with what the map references (e.g. `host_env_var`, `bucket_env_var`). Use `_TEST` suffix or test-specific naming conventions to clearly distinguish test environment variables from production.
