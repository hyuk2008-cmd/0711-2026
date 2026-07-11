-- 사주 챗봇 입력 데이터 저장 테이블
-- Supabase 대시보드 → SQL Editor 에 붙여넣고 Run 하세요.

create table if not exists public.saju_requests (
  id bigint generated always as identity primary key,
  birth_date date not null,          -- 생년월일
  birth_time text,                   -- 태어난 시간 ("12:00" 또는 "모름")
  calendar text,                     -- 양력 / 음력
  gender text,                       -- 남성 / 여성 / 밝히지 않음
  recommended_numbers int[],         -- 추천된 번호 6개
  created_at timestamptz not null default now()
);

-- RLS를 켜고 정책을 만들지 않음
-- → 브라우저(anon key)에서는 접근 불가, 서버(service_role key)만 저장/조회 가능
alter table public.saju_requests enable row level security;
