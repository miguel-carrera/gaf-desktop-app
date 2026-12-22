# Environment Reference - Production Environment

**TEMPLATE:** Required environment variables and access methods for each storage node in `storage-map.yaml` for the **production environment**. Customize env var names to match your project's `storage-map.yaml` (e.g. `host_env_var`, `bucket_env_var`). Set these in the production environment where automations and agents run; never hard-code values in code or in this repo. When an automation runs locally, a git-ignored config file can hold them instead (see `docs/3-phase-process.md`).

---

## relational_db (PostgreSQL) - Production

| Env var | Required | Description |
|---------|----------|-------------|
| `DB_HOST` | Yes | Production database host (from storage-map `host_env_var`). |
| `DB_PORT` | Yes | Port (e.g. `5432`). |
| `DB_NAME` | Yes | Production database name. |
| `DB_USER` | Yes | Production database user. |
| `DB_PASSWORD` | Yes | Production database password (or use IAM/secret manager; inject as env). |

**access_method `SQL_CLIENT`:** Use a PostgreSQL client (e.g. `psycopg2`, `pg`, `sqlalchemy`) to run SQL. Connect using the env vars above. Only query tables listed in storage-map `tables` for this node.

---

## object_store (S3-compatible) - Production

| Env var | Required | Description |
|---------|----------|-------------|
| `S3_BUCKET_NAME` | Yes | Production bucket name (from storage-map `bucket_env_var`). |
| `AWS_ACCESS_KEY_ID` | Yes* | Access key for S3 production bucket. *Omit if using IAM role. |
| `AWS_SECRET_ACCESS_KEY` | Yes* | Secret key for S3 production bucket. *Omit if using IAM role. |
| `AWS_REGION` | No | Region (storage-map may set `region`; override with this if needed). |

**access_method `BOTO3`:** Use the AWS SDK (e.g. boto3 in Python) with the production bucket and credentials above. Paths follow `object_prefix` entities in `data-dictionary.yaml`.

---

## vector_store (Pinecone) - Production

| Env var | Required | Description |
|---------|----------|-------------|
| `PINECONE_API_KEY` | Yes | API key for Pinecone production environment. |
| `PINECONE_ENV` or `PINECONE_HOST` | Yes | Production environment or host (e.g. `us-east1-gcp` or full host URL). |

**access_method `VECTOR_API`:** Use the Pinecone client. Index name and dimension come from storage-map (`index_name`, `dimension`). Metadata must match `vector_namespace` entities in `data-dictionary.yaml`. Embedding dimension must match storage-map (e.g. 1536 for `text-embedding-3-small`).

---

## cache_layer (Redis) - Production

| Env var | Required | Description |
|---------|----------|-------------|
| `REDIS_URL` or `REDIS_HOST` | Yes | Production Redis URL (e.g. `redis://localhost:6379`) or host. |
| `REDIS_PORT` | No | Port if not in URL (default 6379). |
| `REDIS_PASSWORD` | No | Password if required. |

**access_method `KEY_VALUE`:** Use a Redis client. Key patterns and TTLs are defined by `cache_patterns` entities in `data-dictionary.yaml`.

---

## Customization

If you add or rename storage nodes, use `node scripts/register-storage-node.js` for `storage-map.yaml`, then add env vars here (this file is human-edited). Keep env var names in sync with what the map references (e.g. `host_env_var`, `bucket_env_var`). Ensure production environment variables are clearly distinguished from test environment variables.
