-- ======================================================
-- CPA 分录笔记 CloudBase Supabase 版 建表 + 权限 + RLS
-- 使用方法：腾讯云 CloudBase 控制台 → 数据库 → SQL 编辑器 → 全部复制执行
-- 参考文档：https://docs.cloudbase.net/database/postgresql/quickstart
-- ======================================================

-- ======================================================
-- 表 1：用户自己的笔记（对应本地 notes 里 lib='my' 的）
-- ======================================================
CREATE TABLE public.cloud_notes (
  id bigserial PRIMARY KEY,
  note_id varchar(64) NOT NULL UNIQUE,           -- 原始 ID（如 'n_abc123'）
  lib varchar(16) NOT NULL DEFAULT 'my',         -- ex（实例库预置）| my（用户自建）
  chapter_id varchar(64),                        -- 归属章节节点 ID
  kp_id varchar(64),                             -- 归属知识点 ID
  tags text[],
  scenario text,
  memory_hint text,
  remark text,
  steps jsonb NOT NULL DEFAULT '[]',             -- 分录步骤数组（原样存）
  related_ids text[],
  mastered boolean DEFAULT false,
  source varchar(16) DEFAULT 'user',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  owner_id varchar(64) NOT NULL
    DEFAULT (current_setting('request.jwt.claims', true)::json->>'sub')
);
CREATE INDEX idx_notes_owner ON public.cloud_notes(owner_id);
CREATE INDEX idx_notes_updated ON public.cloud_notes(updated_at DESC);

-- ======================================================
-- 表 2：草稿本
-- ======================================================
CREATE TABLE public.cloud_drafts (
  id bigserial PRIMARY KEY,
  draft_id varchar(64) NOT NULL UNIQUE,
  title text,
  steps jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  owner_id varchar(64) NOT NULL
    DEFAULT (current_setting('request.jwt.claims', true)::json->>'sub')
);
CREATE INDEX idx_drafts_owner ON public.cloud_drafts(owner_id);
CREATE INDEX idx_drafts_updated ON public.cloud_drafts(updated_at DESC);

-- ======================================================
-- 启用 RLS
-- 启用后，若未配置任何 Policy，所有非 service_role 用户都无法访问任何数据
-- ======================================================
ALTER TABLE public.cloud_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_drafts ENABLE ROW LEVEL SECURITY;

-- ======================================================
-- GRANT：表级权限（控制每种角色能对表执行哪些操作）
-- anon 角色：不给任何权限（未登录完全不能操作）
-- authenticated 角色：可读可写自己的
-- service_role 角色（API Key）：全部权限，绕过 RLS
-- ======================================================

-- cloud_notes
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cloud_notes TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.cloud_notes_id_seq TO authenticated;
GRANT ALL ON public.cloud_notes TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.cloud_notes_id_seq TO service_role;

-- cloud_drafts
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cloud_drafts TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.cloud_drafts_id_seq TO authenticated;
GRANT ALL ON public.cloud_drafts TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.cloud_drafts_id_seq TO service_role;

-- ======================================================
-- RLS POLICY：行级策略（每种角色能操作哪些具体行）
-- auth.uid() 在 CloudBase 里等价于
--   (current_setting('request.jwt.claims', true)::json->>'sub')
-- ======================================================

-- ---- cloud_notes ----
CREATE POLICY notes_select_own ON public.cloud_notes
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY notes_insert_own ON public.cloud_notes
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY notes_update_own ON public.cloud_notes
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY notes_delete_own ON public.cloud_notes
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- ---- cloud_drafts ----
CREATE POLICY drafts_select_own ON public.cloud_drafts
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY drafts_insert_own ON public.cloud_drafts
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY drafts_update_own ON public.cloud_drafts
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY drafts_delete_own ON public.cloud_drafts
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- ======================================================
-- 完成！验证：
-- 1. 用 Publishable Key + 未登录状态尝试访问表 → 403 或空
-- 2. 注册/登录后 → 可以正常增删改查
-- 3. 换另一个账号登录 → 完全看不到前一个的数据
-- ======================================================
