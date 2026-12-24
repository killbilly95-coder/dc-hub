# DC 허브 — 데이터센터 현황판

국내 데이터센터 건축 인허가(허가 · 착공 · 준공), 확인된 용량, 345kV 변전소 공급 여유,
정보통신업 전력 사용량, 제도 · 일정 · 기사를 한 화면에 모은 정적 사이트. 개인 참고용이며 투자 권유나 의사결정의 근거가 아니다.

## 구조

| 경로 | 내용 |
|---|---|
| `index.html`, `app.js` | 화면. 빌드 없이 그대로 올리면 됨 |
| `data/sites.json` | 인허가 사업장 배열(한 줄에 한 건) |
| `data/meta.json` | 정보통신업 사용량 · 전력자립도 · 변전소 여유 · 제도 · 특구 · 기사 |
| `data/map.json` | 시 · 도 경계 SVG 경로 |
| `data/grid.json` | 계통 대기 지표(전력계통영향평가 단계별 통과, 대기 물량, 심사 기준). **손으로 고치는 파일** |
| `tools/import_seed.py` | 초기 시드 → 위 data 형식 변환(한 번만, 공개 저장소에는 없음) |
| `tools/export_public.py` | 공개 저장소용 폴더 만들기(공개 저장소에는 없음) |
| `tools/build_map.py` | 경계 GeoJSON → `data/map.json` |
| `collectors/permits.py` | 건축HUB 인허가 API로 새 건 추가 · 날짜 갱신(**미검증**) |
| `collectors/news.py` | Google 뉴스 RSS로 최근 기사 갱신. `--sites`는 사업장별 기사까지(다른 사업장 기사가 섞일 수 있어 직접 확인할 때만) |

## 로컬에서 보기

```bash
python3 -m http.server 8000
```

브라우저에서 `http://localhost:8000` (파일을 더블클릭하면 fetch가 막혀 데이터가 안 뜸).

## 갱신 순서

```bash
export DATA_GO_KR_KEY='공공데이터포털 일반 인증키'
python3 collectors/permits.py --probe             # 접속 · 항목 이름 확인, 파일은 안 바꿈
python3 collectors/permits.py --refresh           # 기존 사업장의 허가 · 착공 · 준공일
python3 collectors/permits.py --refresh --scan    # 이미 사업장이 있는 법정동에서 새 사업장까지
python3 collectors/news.py
```

- GitHub에서는 Actions → "사이트 배포와 데이터 갱신" → Run workflow로 같은 일을 한다. 키는 저장소 Secrets의 `DATA_GO_KR_KEY`에만 둔다.
- 매주 월요일 05:23(한국 시각)에 자동으로 돌아 최근 기사와 인허가를 받는다. `--probe`가 정상일 때만 `--refresh --scan`을 하고, 실패하면 데이터를 바꾸지 않는다.
- `permits.py`의 요청주소와 항목 이름은 공개 라이브러리 PublicDataReader와 대조했고, 로직은 가짜 응답으로 시험했다.
  2026-12-24에 GitHub Actions에서 `--probe`로 실제 응답을 확인했다(항목 이름 · 날짜 일치).
- 호출이 끝내 실패하면 파일을 바꾸지 않고 멈춘다.
- `--scan`은 이미 사업장이 있는 법정동만 훑는다. 전국을 보려면 행정안전부 법정동코드 CSV를 `--bjdong`으로 준다.
- 새로 잡힌 건은 좌표가 비어 지도에 안 뜸. 카카오 로컬 API(주소 → 좌표) 등으로 `lon`, `lat`을 채우면 됨(아직 없음).
- 사람이 확인해 넣은 값(이름, 용량, 기사, 좌표)은 수집기가 덮어쓰지 않음.

## 계통 대기 지표 고치기

`data/grid.json`은 보도 · 국감 자료를 손으로 옮긴 값이다. 새 수치가 나오면 `funnel.steps`, `figures`, `history`, `rules`를 고치고
`updated`를 바꾼다. 변전소별 표는 `sites.json`의 `headroomSubs`와 단계로 화면에서 계산하므로 따로 고칠 것이 없다.
2026-12-22에 기사 원문과 대조했다. 원문을 못 연 항목은 `"ok": false`로 두면 화면에 '원문 미확인'이 붙는다.

## 준공 예정 물량

인허가 대장에는 준공 예정일이 없다. 화면이 `sites.json`의 착공일에 공사 기간을 더해 준공 연도를 추정한다.
신축은 기본 28개월(실제 준공 23건 중앙값 27.1개월), 증축 · 대수선은 실제 중앙값 약 5개월을 쓰고, 화면의 슬라이더로 바꿀 수 있다.

## 아직 수집기가 없는 항목

정보통신업 전력 사용량(한전 전력데이터 개방포털), 지역별 발전량(EPSIS), 345kV 변전소 여유(한전 전력공급 여유지도),
제도 · 일정, 분산에너지특구는 초기 시드 값 그대로다.

## 데이터 출처

국토교통부 건축HUB 건축인허가정보, 한국전력 전력데이터 개방포털, 한국전력거래소 EPSIS, 한전 전력공급 여유지도,
정부 · 국회 발표와 언론 보도. 지도 경계: southkorea/southkorea-maps(통계청 2013 경계).
초기 데이터는 [dc.namepf.com](https://dc.namepf.com/) 공개 대시보드의 2026-12-21 스냅샷을 이 형식으로 옮긴 것이다.
공개 저장소에는 원본 스냅샷과 그 운영자가 직접 쓴 메모 · 요약문을 넣지 않았다.
