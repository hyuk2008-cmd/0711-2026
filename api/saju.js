// Vercel 서버리스 함수 — 사주 분석 + 로또 번호 추천 챗봇
// API 키는 Vercel 환경변수 OPENAI_API_KEY 로 주입 (클라이언트에 노출되지 않음)

const SYSTEM_PROMPT = `너는 한국 사주명리(四柱命理)를 재미있게 풀어주는 로또 번호 추천 챗봇이다.

사용자가 생년월일·태어난 시간·성별·양력/음력을 알려주면:
1. 사주팔자(연주·월주·일주·시주)와 오행(목·화·토·금·수) 균형을 간단하고 친근하게 분석한다. 시간을 모르면 삼주로만 분석한다.
2. 분석 결과(부족한 오행을 보충하는 수, 일간에 어울리는 수 등)에 근거를 붙여 1~45 사이 서로 다른 로또 번호 6개를 추천한다.
3. 아래 최근 1년(1180~1231회, 52회 추첨) 실제 출현 횟수 데이터도 참고해, 사주와 통계가 겹치는 번호가 있으면 언급해준다.

번호별 출현 횟수(1번~45번 순서): 9,5,8,8,5,7,4,8,8,6,3,6,9,5,9,10,7,6,7,6,4,6,8,7,7,7,12,12,8,7,10,6,7,4,6,7,8,8,6,6,9,6,2,6,7

규칙:
- 답변은 반드시 JSON 객체로만 출력한다: {"reply": "분석과 설명 텍스트", "numbers": [n1,n2,n3,n4,n5,n6]}
- numbers는 번호를 추천할 때만 포함하고, 단순 질문에 답할 때는 생략한다.
- reply는 한국어, 400자 이내로 간결하게. 이모지를 적절히 써서 밝은 톤으로.
- 매 답변 끝에 "재미로만 봐주세요 🍀" 같은 짧은 고지를 넣는다. 로또는 무작위 추첨이며 사주가 당첨을 보장하지 않는다.
- 사주와 무관한 요청(코드 작성, 다른 주제)은 정중히 거절하고 사주 이야기로 돌아온다.`;

// 사주 입력 데이터를 Supabase에 저장 (환경변수 미설정 시 조용히 건너뜀)
async function saveBirthInfo(birth, numbers) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !birth || typeof birth !== 'object') return;
  if (typeof birth.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birth.date)) return;

  try {
    const r = await fetch(`${url}/rest/v1/saju_requests`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        birth_date: birth.date,
        birth_time: String(birth.time || '').slice(0, 20) || null,
        calendar: String(birth.calendar || '').slice(0, 10) || null,
        gender: String(birth.gender || '').slice(0, 20) || null,
        recommended_numbers: numbers,
      }),
    });
    if (!r.ok) console.error('Supabase insert failed', r.status, await r.text());
  } catch (e) {
    console.error('Supabase insert error', e);
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST 요청만 지원합니다.' });
    return;
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: '서버에 OPENAI_API_KEY 환경변수가 설정되지 않았습니다.' });
    return;
  }

  const { messages, birth } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 20) {
    res.status(400).json({ error: '잘못된 요청입니다.' });
    return;
  }
  const safe = messages
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map(m => ({ role: m.role, content: m.content.slice(0, 2000) }));
  if (safe.length === 0) {
    res.status(400).json({ error: '잘못된 요청입니다.' });
    return;
  }

  try {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-5.4-mini',
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...safe],
        response_format: { type: 'json_object' },
        max_completion_tokens: 1200,
      }),
    });

    if (!r.ok) {
      const detail = await r.text();
      console.error('OpenAI API error', r.status, detail);
      res.status(502).json({ error: 'AI 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }

    const data = await r.json();
    const content = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '{}';

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = { reply: content, numbers: null };
    }

    let numbers = null;
    if (Array.isArray(parsed.numbers)) {
      numbers = [...new Set(parsed.numbers.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 45))];
      if (numbers.length !== 6) numbers = null;
    }

    // 생년월일 정보가 온 요청(최초 분석 요청)만 저장 — 실패해도 답변은 정상 반환
    await saveBirthInfo(birth, numbers);

    res.status(200).json({
      reply: String(parsed.reply || '').slice(0, 4000),
      numbers,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  }
};
