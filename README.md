# 지하철 운전 시험판

서울 2호선과 4호선, 경의중앙선(문산~용문)을 기관사 자리에서 운전하는 웹 게임입니다. 설치 없이 폰과 PC 브라우저에서 열립니다.

**바로 하기: https://effortball-cloud.github.io/seoul-subway-driver/**

A browser game where you drive Seoul Subway Line 2, Line 4 and the Gyeongui-Jungang Line, built with three.js on real station distances and OpenStreetMap data. No install, no build step.

> 개인이 만든 비공식 게임입니다. 서울교통공사, 한국철도공사와 관계가 없습니다.

## 조작

| | 폰 | PC |
|---|---|---|
| 가속 쪽 한 칸 | 가속 | ↑ 또는 W |
| 제동 쪽 한 칸 | 제동 | ↓ 또는 S |
| 비상 제동 | 비상 | Space |

출발할 때는 가속을 여러 번 누릅니다. 역에 다가가면 역 이름과 내리는 문, 환승 노선을 한국어와 영어로 방송합니다. 정차 위치 1 m 안에 세우면 연속 점수가 쌓입니다.

## 실제 값과 어림

- 실제 자료: 역 순서, 역간거리, 구간 소요시간, 선로 곡선, 터널 입구, 강, 도로, 건물이 앉은 자리
- 경의중앙선은 공개된 역간거리 자료를 구하지 못해 거리를 지도 선로로 쟀습니다. 소요시간과 최고 속도는 2·4호선 값에 맞춘 어림입니다
- 고가, 땅 위, 지하 구간은 지도에 표시된 대로 나눴습니다. 경의중앙선은 실제처럼 왼쪽 선로로 달립니다
- 내리는 문 방향은 역마다 확인했습니다. 지상역은 지도의 승강장 자리로 쟀고 지하역은 위키백과 역 문서를 봤습니다. 용문역은 승강장이 양쪽에 있어 왼쪽으로 정했습니다
- 안내방송은 직접 쓴 문장을 합성 목소리로 만들었습니다. 실제 방송 음원이나 성우 목소리를 쓰지 않았습니다. 방송이 나오는 때도 실제와 다릅니다
- 어림: 땅과 산의 높이, 층수 자료가 없는 건물의 높이, 건물 겉모습, 역 안 생김새, 나무와 차의 위치
- 지도에 건물이 비어 있는 골목은 낮은 집으로 채웠습니다. 실제 건물이 아닙니다
- 넣지 않은 것: 기울기, 신호, 구간별 제한속도

## 내 컴퓨터에서 열기

```
python -m http.server 8841 --directory game
```

`http://localhost:8841`을 엽니다. 빌드 과정은 없습니다.

자료를 다시 만들 때만 아래를 씁니다. 원본 파일은 저장소에 없으니 각 스크립트 위쪽에 적힌 곳에서 받아 경로를 맞춥니다.

- `make_data.py`: 역간거리와 좌표로 `game/data.js`를 만듭니다
- `make_geo.py`: OpenStreetMap 원본으로 `game/geo/*.json`을 만듭니다 (duckdb, numpy, scipy, opencv-python 필요)
- `make_say.py`: 안내방송 문장 목록을 만들고 녹음을 `game/snd/say/*.mp3`로 다듬습니다 (ffmpeg 필요)
- `make_img.py`: 원본 그림을 이어 붙는 재질로 다듬습니다

## 라이선스

| 대상 | 라이선스 |
|---|---|
| 코드와 `game/img` 그림 | [MIT](LICENSE). 그림은 Z-Image로 생성 |
| `game/geo` 지도 자료 | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) |
| `game/data.js` 역 자료 | 서울 열린데이터광장 공공데이터(OA-12034, OA-22534, OA-21232), 이용허락범위 제한 없음. 경의중앙선 거리는 위 지도에서 잰 값(ODbL) |
| `game/snd` 소리 | CC0 1.0. [만든 이 목록](game/snd/CREDITS.md) |
| `game/snd/say` 안내방송 | [MIT](LICENSE). Qwen3-TTS로 생성 |
| `game/vendor` three.js | [MIT](game/vendor/LICENSE) |
