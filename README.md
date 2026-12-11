# dsh-stt

DeepSeek Harness용 음성-STT 플러그인. 대화 입력창의 마이크 버튼과 질문 카드의 플로팅 마이크에서 녹음하면, 로컬 사이드카(Cohere Transcribe 2.0)가 전사한 텍스트를 입력 칸에 넣어 준다.

## 특징

- **로컬 전사**: 사이드카(`127.0.0.1:18230`)가 기기를 떠나지 않는 오디오로 전사. 디바이스는 CUDA → MPS → CPU 자동 선택.
- **두 개의 녹음 경로**: 도구줄 마이크(초안 삽입) + 질문 카드가 떴을 때 추가 답변 줄에 붙는 플로팅 마이크.
- **스크롤 파형**: 녹음 중 시간 흐름 Strip 차트로 음성이 있는지/없는지를 실시간 표시.
- **정지 키 옵션**: 기본 `Enter`. 번들 패치 `config.stopKey` 또는 사이드카 API로 변경.
- **옵션 API**: `GET/PUT /v1/config` — `{"stopKey": "..."}` 를 런타임에 읽고 변경.
- **모델 교체**: env `STT_MODEL_ID`(기본 `CohereLabs/cohere-transcribe-2.0`), 포트는 `STT_PORT`(기본 18230).

## 설치

다른 컴퓨터에서 DSH 플러그인 관리자로 설치한다:

```
plugin_manager install_bundle → target: "github:TraceofLight/dsh-stt"
```

첫 적용 시 호스트가 `server/setup.mjs`(Node)를 통해 벤브를 자동 구축한다. 전제조건: Python 3.10+ 또는 `uv` 중 하나(없으면 경고 후 중단, 호스트는 크래시하지 않음), Windows에서는 NVIDIA GPU 발견 시 CUDA 휠 인덱스를 사용. 모델 가중치는 첫 전사 시 다운로드된다. 구축 로그는 `server/setup.log`에 남는다.

이 컴퓨터(개발용)는 로컬 경로 링크 설치다:

```
plugin_manager install_bundle → target: <이 폴더의 절대 경로>
```

## 구조

- `index.js` — 호스트 절반: 사이드카 기동/30초 생존 점검/정리(Windows는 `taskkill`, POSIX는 프로세스 그룹 kill), 설정 실패 백오프.
- `client.js` — 브라우저 절반: 마이크 버튼·파형·전사 삽입·플로팅 마이크·정지 키.
- `server/server.py` — FastAPI 사이드카: `/health`, `/v1/audio/transcriptions`, `/v1/config`. 디바이스 CUDA → MPS → CPU.
- `server/setup.mjs`, `server/requirements.txt` — Fresh 머신 벤브 빌드(플랫폼 무관, `uv` 우선·없으면 `python3`/`python`/`py -3`).
- `test/platform.test.js` — 플랫폼 선택/부트스트랩/호스트 안전성 단위 테스트(`node --test`).
- `cordis.patch.yml` — 번들 패치(`stopKey` 등 설정).
- `locale/ko.json`, `locale/en.json` — 라벨.

## 옵션 API

```
curl http://127.0.0.1:18230/v1/config
curl -X PUT http://127.0.0.1:18230/v1/config -H 'Content-Type: application/json' -d '{"stopKey":"Space"}'
```

클라이언트는 마운트 시 이 값을 읽어 정지 키에 반영한다.

## 자동 업데이트

일일 스케줄 작업이 레포를 `git pull --ff-only` 한 뒤 변경이 있으면 번들을 재적용한다. 알림이 시끄러우면 작업을 일시정지하고, 재확인 후 재개한다.

## 라이선스

모델 가중치는 Apache-2.0(Cohere Transcribe 2.0). 코드 라이선스는 저장소 관리자가 별도 명시 전까지 개인 사용 전제로 한다.