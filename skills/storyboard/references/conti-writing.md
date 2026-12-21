# 시나리오로 콘티 작성

콘티 docx(카메라·DOF·연기)가 없고 시나리오만 있을 때, Claude가 **씬 나누기 + 작품 원칙**과 **씬마다 콘티(컷 표)**를 직접 쓴다. 결과는 콘티 합본(`conti.mjs`)이 만드는 것과 같은 형식이라, 그 뒤 단계(기준서·블록아웃·그림·보드)가 그대로 쓴다.

- **어떻게 찍을지**(숏을 고르는 기준, 길이, 컷 연결, 대사와 리액션, 장르별 방법, 고쳐 쓰기)는 `conti-craft.md`에 있다. 2절을 하기 전에 먼저 읽는다. 이 문서는 형식과 번호 규칙이다.
- 콘티를 쓴 씬은 `scene.json`에 `contiSource: "claude"`가 있다. 이 씬에서는 `conti.mjs`를 돌리지 않는다(conti.json을 비워 덮어쓴다).
- 모든 판단은 1차 추정이다. 애매한 것은 worklog **검수 요청** 표에 올린다(무엇, 1차 추정, 다른 선택지, 영향받는 숏, 근거).

## 1. 씬 나누기 + 작품 원칙 (작품 단위, `<작품>/_scenario/`)

입력: `_scenario/scenario.txt`(시나리오 글자), 자료 폴더(캐릭터·배경·프랍), 작업자 메모(전체 목표 길이 등).

### scenes.json — 시퀀스마다 한 씬

```json
{ "title": "아버지의 기억", "totalSec": 210,
  "scenes": [
    { "code": "S01", "title": "병실 / 오후", "place": "요양병원 1인실", "time": "오후", "kind": "현실",
      "lines": [2, 23], "cast": ["수연", "아버지"], "dialogue": 4, "estSec": 45,
      "location": "병실", "summary": "수연이 사진을 보여 주지만 아버지는 딸을 알아보지 못한다." } ] }
```

- 제목줄(`장소 / 시간`, `(꿈 속) 장소 / 시간`, `장소 (시간경과)`)마다 한 씬. 제목줄이 없는데 장소·시간이 바뀌면 나누고 검수 요청에 올린다.
- `kind`: 현실 / 꿈 / 회상 / 상상. `location`: 같은 공간을 쓰는 씬끼리 같은 이름(장소 라이브러리 하나를 같이 쓴다).
- `lines`: scenario.txt의 줄 번호 [처음, 끝]. `estSec`: 2.4절 길이 추정. 작업자 목표 길이가 있으면 비율로 맞춘다.

### style.json — 작품 원칙 (모든 씬의 콘티가 따른다)

대본을 읽고 **이 작품의 장르·톤·감정 흐름에 맞는 시네마틱 렌즈와 심도**를 정한다. 값은 예시를 베끼지 말고 대본에서 근거를 찾는다.

```json
{ "aspect": "2.39:1",
  "principles": ["감정 흐름: …", "현실 시퀀스는 고정·절제된 카메라, 꿈은 …", "180° 축과 시선 일치 유지"],
  "lenses": [ { "cam": "A", "role": "병실 마스터", "mm": "35" }, { "cam": "B", "role": "수연 CU", "mm": "85" } ],
  "presets": { "D01": { "f": "f/8–11", "depth": "Very Deep", "note": "꿈 속 골목 전경 — 공간 전체를 읽게" } },
  "sequences": { "현실": "…", "꿈": "…" } }
```

- **렌즈**: 인물·역할별로 카메라를 나눈다(마스터, 인물별 CU, 리버스, 인서트, 특수 시퀀스). 풀프레임 환산 mm. 친밀한 드라마는 35·50·85 중심, 고립·압박은 망원 압축, 꿈·환상은 와이드 왜곡이나 매크로처럼 시퀀스 성격에 맞춘다.
- **DOF 프리셋**: D01부터 깊은 것 → 얕은 것, 마지막에 Rack Focus·Macro 같은 특수. 프리셋마다 f값, 깊이 이름, **언제 쓰는지**(감정·시퀀스)를 적는다. 대략 5~8개.
- 작업자가 고치면 그 값이 확정이다. 씬 콘티는 style.json을 따르고, 씬만의 예외는 파트 메모에 적는다.

## 2. 씬 콘티 (씬 단위, `<작품>/<씬>/conti.json`·`cuts.json`)

입력: `conti-craft.md`, 시나리오 전체(이 씬의 줄 + 다른 씬과의 연결), 있으면 다른 씬의 `cuts.json`, `_scenario/style.json`, `sheets/`(인물·배경), 작업자 메모.

### 2.1 숏 나누기

- **CUT = 하나의 셋업·비트 묶음**, 숏은 그 안의 카메라 하나: `01-A`, `01-B`, `02-A` … (CUT 번호 두 자리, 숏은 A부터).
- **파트**: 감정 비트로 CUT 몇 개씩 묶는다. `range: "1–3"`, `title: "낯선 미소"`. 파트 메모(`notes.perf / dof / camera`)에 그 파트의 연기 원칙, 대사 원문(CUT별), 연속성 규칙을 적는다.
- **설정숏**으로 공간과 시간을 먼저 보여 준다(씬 첫 CUT). 묘사 한 줄이 늘 숏 하나는 아니다(`conti-craft.md` 1장).
- **대화**: 마스터(2인) → 말하는 사람 MS/MCU → 듣는 사람 리액션 → 감정이 정점이면 CU. 리액션이 대사보다 중요한 순간(못 알아봄, 말을 잇지 못함)은 리액션 숏을 따로 둔다.
- **인서트**: 시나리오에 적힌 소품·손 동작(액자, 손 포개기, 링거 방울)은 인서트 ECU/CU.
- **전환**: 씬 끝·처음의 전환(소리가 늘어짐, 방울이 공중에서 멈춤, 물감이 번짐, 장면이 녹아내림)은 숏 하나로 세우고 `camera.desc`와 파트 메모 `camera`에 연출을 적는다(그림·영상 단계에서 쓴다).
- 숏 수는 대략 **씬 길이(초) ÷ 3~4**. 대사·리액션이 많으면 늘고, 롱테이크 무빙이면 준다.
- 이어지는 숏의 대상이 같으면 **30도 법칙**(`conti-craft.md` 3.1)을 지킨다.

### 2.2 숏마다 정하는 것 (cuts.json 한 줄)

```json
{ "cut": "03-B", "part": "1–3", "in": "00:12.000", "out": "00:16.000", "dur": 4, "moving": false,
  "camera": { "size": "MCU", "mm": "85", "move": "Static", "desc": "아버지 — 정면에서 왼쪽 35°, 눈높이. 낯선 사람을 대하는 예의 바른 미소" },
  "dof": { "preset": "D05", "f": "f/2–2.8", "depth": "Shallow", "note": "", "focus": "아버지 눈", "move": "Eye Lock" },
  "perf": { "act": "사진을 한참 보다가 수연을 본다. 예의 바른 미소 P2", "level": "2", "line": "아버지 “예쁜 아이네요. ……근데 누구시더라?”" } }
```

- `camera.size` — 블록아웃이 아는 이름만: `EWS` `VWS` `WS` `FS` `MWS` `MS` `2 MS` `Group MS` `MCU` `2 MCU` `CU` `Tight CU` `ECU`.
- `camera.mm` — style.json 렌즈 세트 안에서. `camera.move` — `Static`, `Slow Push`, `Very Slow Push`, `Pull Back`, `Pan`, `Short Pan`, `Tilt Up`, `Tilt Down`, `Tracking`, `Forward Tracking`, `Back Tracking`, `Side Tracking`, `Follow`, `Arc`, `Arc Pan`, `Crane Up`, `Crane Down`, `Handheld`, `POV`, `Reveal` 중에서(필요하면 새 이름을 쓰고 검수 요청에). `moving` = move가 Static이 아니면 true.
- `camera.desc` — 화면에 무엇이 보이는지 한 줄(인물·소품·배경 방향). **카메라가 대상의 어느 쪽에서 보는지**를 함께 적는다: `정면에서 왼쪽 35°, 눈높이`(정면 = 인물이 바라보는 쪽, 왼쪽 = 그 인물의 왼쪽. 소품은 "문 쪽에서"처럼 장소로 적는다). 블록아웃이 이 값으로 카메라를 놓고, 30도 법칙도 이 값으로 확인한다.
- `dof.preset` — style.json 프리셋. `f`·`depth`는 그 프리셋 값 그대로. `focus` — 초점 대상. `move` — `Fixed`, `Eye`, `Eye Lock`, `Follow`, `Rack`(→ 로 앞뒤: `focus: "액자 → 수연"`), `Deep`, `Selective`.
- `perf.act` — 연기 비트(동작·표정)와 강도 표기. `perf.level` — `0`~`5`(P0 Neutral / P1 Micro / P2 Subtle / P3 Visible / P4 Strong / P5 Explosive). `perf.line` — 그 숏에서 들리는 대사 `인물 “…”`, 여러 명이면 ` / `로, 없으면 `—`. V.O.는 `아버지(V.O.) “…”`.
- `in`/`out`/`dur` — 앞 숏부터 이어서 계산(초, 소수 0.5 단위까지).

### 2.3 conti.json

콘티 합본의 conti.json과 같은 모양. 사람이 만든 원본이 없으므로 Claude가 쓴 것을 원본으로 둔다.

```json
{ "scene": "S01", "title": "병실 / 오후", "total": "00:45.000",
  "sources": [{ "file": "_scenario/scenario.txt", "kind": "scenario", "title": "아버지의 기억 (줄 2–23)" }],
  "principles": { "camera": ["…"], "dof": ["…"], "perf": ["감정 흐름 …", "P0 Neutral / P1 Micro / … / P5 Explosive"] },
  "presets": { "…": "style.json presets 그대로" }, "lenses": [ "style.json lenses 그대로" ],
  "parts": [{ "range": "1–3", "title": "…", "notes": { "perf": ["CUT 02 수연 “아빠, 이거 기억나? …”"], "dof": [], "camera": [] } }],
  "checks": [], "shots": [ { "cut": "01-A", "part": "1–3", "camera": { "size": "…", "mm": "…", "move": "…", "desc": "…", "sec": "5" },
    "perf": { "beat": "…", "level": "1" }, "dof": { "preset": "…", "focus": "…", "move": "…", "f": "…", "depth": "…" },
    "dur": 5, "in": "00:00.000", "out": "00:05.000", "missing": [], "moving": true } ] }
```

cuts.json은 `{ "scene", "parts": [{range, title}], "cuts": [위 2.2 한 줄들] }`.

### 2.4 길이 추정

숏 종류별 길이는 `conti-craft.md` 2장을 따른다(짧은 쪽에서 시작, 3.5초를 넘으면 이유).

- 대사: 한국어 초당 4~5음절 + 0.5초. 말줄임(……)·망설임은 0.5~1초 더.
- "한참", "천천히"처럼 대본이 시간을 요구하는 곳만 4~6초.
- 10초를 넘는 숏은 무빙 롱테이크일 때만.

### 2.5 확인

- 모든 대사가 어느 숏에 들어갔는지, 시나리오의 묘사 줄이 빠짐없이 숏이 됐는지 표로 대조한다.
- `conti-craft.md` 8장(고쳐 쓰기)을 했는지. 이어지는 숏의 대상이 같은 짝마다 각도 차이와 크기 차이를 확인한다.
- 같은 인물의 연속 숏에서 180° 축·시선 방향이 뒤집히지 않는지 본다(리버스는 축 같은 쪽).
- 총 길이가 scenes.json `estSec`(목표)와 ±20% 안인지. 벗어나면 이유를 답에 적는다. 짧게 나온 콘티를 목표에 맞추려고 숏을 늘리지 않는다.
- 추정(숏 구성 선택, 렌즈·심도 선택 이유가 대본에서 약한 것, 시간 배분)은 검수 요청에.
