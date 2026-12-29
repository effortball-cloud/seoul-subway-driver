# 소리 출처

| 파일 | 원본 | 만든 이 | 라이선스 | 쓴 구간 |
|---|---|---|---|---|
| bed.mp3 | 140802_London_TubeWestminsterVictoriaIn_R.wav — https://freesound.org/people/blaukreuz/sounds/252288 | blaukreuz | CC0 1.0 | 1:23.9~1:36.5, 모노로 변환 |
| pass.mp3 | Train Passing — https://freesound.org/people/Fission9/sounds/502935 | Fission9 | CC0 1.0 | 0:04.9~0:12.7, 모노로 변환 |
| air.mp3 | Subway Riding in Vienna — https://freesound.org/people/Breviceps/sounds/462658 | Breviceps | CC0 1.0 | 0:42.66~0:43.21, 모노로 변환·앞뒤 페이드 |
| open.mp3 | train door open 2a (no beeping) — https://freesound.org/people/Yoyodaman234/sounds/341328 | Yoyodaman234 | CC0 1.0 | 0:00.95~0:02.65, 모노로 변환·14 dB 키움·앞뒤 페이드 |
| close.mp3 | 03,1_closing_the_metro_door.wav — https://freesound.org/people/15GPanskaHladikova_Danuse/sounds/461094 | 15GPanskaHladikova_Danuse | CC0 1.0 | 전체 1.68초, 모노로 변환·앞뒤 페이드 |

Openverse 검색(license=cc0)으로 찾아 Freesound 미리듣기 mp3를 받았다. 주행음과 공기 소리는 런던·빈 지하철 실내 녹음이고 스치는 소리(pass.mp3)는 역에서 녹음한 다른 전동차다. 서울 2호선 녹음이 아니다.

`say` 폴더의 안내방송(버스는 `say/3217`, `say/144`, `say/2211`, `say/145`, `say/2112`)은 녹음이 아니라 합성음이다. 문장은 직접 썼고 목소리는 글로 설명해서 새로 만들었다(Qwen3-TTS 1.7B VoiceDesign, Apache-2.0). 실제 성우 목소리나 운영사 방송을 쓰거나 따라 하지 않았다.

닫힘 알림음(솔→레 두 음)은 녹음이 아니라 game.js `chime`이 직접 만든다. 실제 운영사 차임을 따라 하지 않았다. 기관사 모드의 경고음과 경적도 game.js가 직접 만든다. 버스의 노면 소리와 지나가는 차 소리는 위 지하철 녹음(bed.mp3, pass.mp3)의 빠르기와 음색을 바꿔 쓴 것이고 모터음은 코드로 만든다. 실제 버스 녹음이 아니다.
