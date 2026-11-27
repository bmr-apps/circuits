// 회로 저장 — 브라우저(localStorage) + 로그인하면 Supabase(circuits.projects)
import { local } from './store.js';
import { supabase } from './supabase.js';

const KEY = 'saved';
const MAX = 40;

export function listLocal() {
  const arr = local.get(KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveLocal(entry) {
  const list = listLocal();
  const item = { ...entry, id: entry.id || 'p' + Date.now().toString(36), updated: new Date().toISOString() };
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = item; else list.unshift(item);
  local.set(KEY, list.slice(0, MAX));
  return item;
}

export function deleteLocal(id) {
  local.set(KEY, listLocal().filter((x) => x.id !== id));
}

export function lastLocal() {
  const list = listLocal();
  return list[0] || null;
}

export async function cloudEnabled() {
  try {
    const { data } = await supabase.auth.getSession();
    return !!data?.session?.user;
  } catch { return false; }
}

export async function listCloud() {
  const { data, error } = await supabase.from('projects')
    .select('id,name,updated_at,data')
    .order('updated_at', { ascending: false })
    .limit(30);
  if (error) throw new Error(cloudMessage(error));
  return (data || []).map((r) => ({ id: 'c' + r.id, cloudId: r.id, name: r.name, updated: r.updated_at, ...(r.data || {}) }));
}

export async function saveCloud(entry) {
  const payload = { name: entry.name || '이름 없는 회로', data: entry.data || {} };
  const { data, error } = await supabase.from('projects').insert(payload).select('id').single();
  if (error) throw new Error(cloudMessage(error));
  return 'c' + data.id;
}

export async function deleteCloud(cloudId) {
  const { error } = await supabase.from('projects').delete().eq('id', cloudId);
  if (error) throw new Error(cloudMessage(error));
}

function cloudMessage(error) {
  const m = String(error?.message || error);
  if (/relation|does not exist|schema/i.test(m)) return '서버 저장 표가 아직 준비되지 않았어요 — 잠시 뒤 다시 시도해 주세요';
  if (/permission|policy|row-level|JWT/i.test(m)) return '로그인 정보가 만료됐어요 — 다시 로그인해 주세요';
  return '서버 저장에 실패했어요: ' + m;
}
