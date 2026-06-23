-- ============================================
-- FUNÇÕES NECESSÁRIAS NO SUPABASE
-- Execute este SQL no SQL Editor do Supabase
-- (https://supabase.com/dashboard/project/SEU_PROJECT/sql/new)
-- ============================================

-- 1. Tamanho do banco em bytes
CREATE OR REPLACE FUNCTION get_db_size()
RETURNS bigint
LANGUAGE sql
AS $$
  SELECT pg_database_size(current_database());
$$;

-- 2. Conexões ativas
CREATE OR REPLACE FUNCTION get_active_connections()
RETURNS integer
LANGUAGE sql
AS $$
  SELECT count(*)::int FROM pg_stat_activity WHERE state = 'active';
$$;

-- 3. Tamanho de cada tabela (apenas schema public)
CREATE OR REPLACE FUNCTION get_table_sizes()
RETURNS TABLE(table_name text, size_bytes bigint)
LANGUAGE sql
AS $$
  SELECT
    relname::text AS table_name,
    pg_total_relation_size(relid) AS size_bytes
  FROM pg_catalog.pg_statio_user_tables
  WHERE schemaname = 'public'
  ORDER BY pg_total_relation_size(relid) DESC;
$$;

-- 4. Tamanho do Storage (arquivos)
CREATE OR REPLACE FUNCTION get_storage_size()
RETURNS bigint
LANGUAGE sql
AS $$
  SELECT COALESCE(SUM((metadata->>'size')::bigint), 0) FROM storage.objects;
$$;

-- 5. Contagem aproximada de registros de todas as tabelas do schema public
CREATE OR REPLACE FUNCTION get_record_counts()
RETURNS TABLE(table_name text, record_count bigint)
LANGUAGE sql
STABLE
AS $$
  SELECT relname::text, n_live_tup::bigint
  FROM pg_stat_user_tables
  WHERE schemaname = 'public'
  ORDER BY n_live_tup DESC;
$$;
