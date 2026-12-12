# dsh-stt

DeepSeek Harness용 음성 입력 플러그인. 설정 가능한 **OpenAI/Whisper 호환 STT API**의 얇은 클라이언트다. 모델은 호스팅하지 않는다.

- 브라우저 절반(`client.js`): 대화 입력창 마이크 버튼과 질문 카드의 플로팅 마이크로 녹음해 WAV를 만든다.
- 호스트 절반(`index.js`): `127.0.0.1:18230`에서 작은 HTTP 프록시가 요청을 설정된 업스트림으로 전달한다. 브라우저가 원격 서버를 직접 부를 때의 CORS 문제를 피하고, API 키를 브라우저에 노출하지 않기 위해서다. Node 내장 모듈만 쓰며 자식 프로세스를 띄우지 않는다.

## 개인정보 고지

녹음된 오디오는 **설정한 STT API 주소로 전송**된다. 신뢰하는 서버만 지정한다. 외부로 보내고 싶지 않다면 아래 "로컬 서버 사용"처럼 로컬 주소를 지정한다.

## 설치와 업데이트

DSH 사이드바 **Plugins** → **Add plugin**에 아래 주소를 입력해 설치한다.

```text
git+https://github.com/TraceofLight/dsh-stt.git
```

업데이트는 **Plugins** → 이 플러그인 행의 **Configure** 아래쪽 **업데이트** 칸에서 한다. 설치한 GitHub 저장소의 `package.json` `version`을 읽어 현재 버전보다 높으면 **업데이트** 버튼이 나타나고, 확인하면 플러그인이 잠시 꺼졌다가 새 버전으로 다시 켜진다. 설정은 유지된다. 업데이트에 실패해 플러그인이 목록에서 사라졌다면 같은 주소로 다시 추가한다.

- GitHub 주소로 설치한 경우에만 동작한다. 로컬 폴더(`link:`)로 설치했거나 특정 커밋으로 고정(`#<해시>`)한 설치는 업데이트 칸이 이유만 알려 준다.
- 새 버전 감지는 `package.json`의 `version` 값으로 한다. 사용자에게 나가는 변경이면 이 값을 올린다.

## 설정

DSH 사이드바 **Plugins** → 이 플러그인 행의 **Configure**에서 수정한다. 저장하면 재시작 없이 다음 요청부터 반영된다.

| 필드 | 기본값 | 설명 |
|---|---|---|
| `baseURL` | `''` | 업스트림 `/v1` 주소. 비어 있으면 음성 입력이 `503 not-configured`로 거절된다. |
| `model` | `whisper-1` | 요청마다 이 값으로 `model` 필드를 덮어쓴다. |
| `apiKeyEnv` | `DSH_STT_API_KEY` | 키 **참조 이름**(자격 증명 저장소/환경변수 이름). 비우면 `Authorization` 헤더 없이 요청한다. |
| `stopKey` | `Enter` | 녹음 정지 키. |

API 키 값은 설정 화면의 "API 키 값"(비밀번호 입력)에 입력해 저장하면 DSH 자격 증명 저장소에 기록된다. 저장된 값은 화면에 표시되지 않고 "설정됨/설정 안 됨"만 보인다. 호스트는 요청마다 키를 다시 읽으므로 키를 바꿔도 재시작이 필요 없다. 환경변수(`DSH_STT_API_KEY` 등)로 지정해도 된다. 키가 없으면 업스트림을 부르지 않고 `401 missing-credential`을 돌려준다.

## 로컬 서버 사용

`baseURL`을 `http://127.0.0.1:<포트>/v1` 같은 로컬 Whisper 호환 서버로 지정하고, 키가 필요 없는 서버라면 `apiKeyEnv`를 비운다.

## 프록시 API

`127.0.0.1:18230`. `Host`가 루프백(`127.0.0.1`, `localhost`, `[::1]`)이 아니거나, `Origin`이 루프백 http 주소도 DSH Desktop 앱 오리진(`dsh-app://app`)도 아니면 `403`으로 거부한다. API 키를 쓰는 프록시를 악성 웹페이지가 사용하지 못하게 하기 위해서다. 허용된 오리진만 `Access-Control-Allow-Origin`으로 반영하고, `OPTIONS`는 `204`.

| 요청 | 응답 |
|---|---|
| `GET /health` | `{"status":"ok","configured":boolean}` (키·주소는 노출하지 않음) |
| `GET /v1/config` | `{"stopKey":"..."}` |
| `POST /v1/audio/transcriptions` | multipart(`file`=WAV)를 받아 `model`을 설정값으로 덮어쓰고 `${baseURL}/audio/transcriptions`로 전달. 업스트림의 상태 코드와 JSON을 그대로 반환 |

오류: 본문 25 MiB 초과 `413`, `baseURL` 비어 있음 `503 not-configured`, 키 없음 `401 missing-credential`, 업스트림 연결 실패 `502 upstream-unreachable`, 60초 초과 `504 upstream-timeout`, 그 외 경로 `404`.

## 구조

- `index.js` — 호스트 절반: `Config`(모두 `.volatile()`), 프록시 팩토리 `createProxy`, `apply`.
- `client.js` — 브라우저 절반: 마이크·파형·전사 삽입·정지 키, Plugins 설정 폼, 업데이트 확인·실행.
- `cordis.patch.yml` — 번들 패치(기본 설정, `baseURL`은 비어 있음).
- `locale/ko.json`, `locale/en.json` — 플러그인 제목·설명.
- `test/` — `node --test` 단위 테스트(가짜 업스트림 HTTP 서버 사용).

## 테스트

```
node --test
```
