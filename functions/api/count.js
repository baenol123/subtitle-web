// 자막 생성 수 익명 집계 (Cloudflare Pages Function, POST /api/count)
//
// 브라우저는 "실행 1번 + 완성된 자막 파일 수"라는 숫자 하나만 보낸다.
// 파일명·내용·API 키·쿠키·식별자는 받지 않고, 요청자의 IP도 저장하지 않는다.
// 결과는 KV 네임스페이스(바인딩 이름 STATS)에 한국 날짜별 키 하나로 쌓인다:
//   day:2026-12-12 → {"runs":3,"files":7}
// KV 바인딩이 없으면 아무것도 저장하지 않고 204만 돌려준다 (사이트 동작에는 영향 없음).
// KV는 원자적 증가가 없어 동시에 들어온 요청 몇 건이 빠질 수 있다 — 대략적인 규모 파악용.

const MAX_FILES_PER_RUN = 1000;

export function kstDay(now = new Date()) {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function parseFileCount(text) {
  const n = Number(String(text).trim());
  if (!Number.isInteger(n) || n < 1 || n > MAX_FILES_PER_RUN) return null;
  return n;
}

export async function onRequestPost({ request, env }) {
  const files = parseFileCount(await request.text());
  if (files === null) return new Response(null, { status: 400 });
  if (!env.STATS) return new Response(null, { status: 204 });

  const key = `day:${kstDay()}`;
  try {
    const prev = (await env.STATS.get(key, 'json')) || { runs: 0, files: 0 };
    await env.STATS.put(key, JSON.stringify({
      runs: (prev.runs || 0) + 1,
      files: (prev.files || 0) + files,
    }));
  } catch (err) {
    // 무료 플랜 하루 쓰기 한도 초과 등 — 집계만 빠지고 사용자에게는 영향 없음
    console.warn('usage count failed:', err instanceof Error ? err.message : err);
  }
  return new Response(null, { status: 204 });
}
