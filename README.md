# 잔불

작은 성냥불을 지피고 한동안 닫아 두었다가 다시 돌아오는 모바일 3D 방치형 게임이다.

**[게임 열기](https://mathtjungsw.github.io/janbul-campfire/)**

안드로이드 크롬에서 주소를 열고 **구글로 로그인**을 누른다. 홈 화면에서 바로 열려면 크롬 메뉴에서 설치한다. 게임 상단 **사용법**에서 연료와 성장 방식을 볼 수 있고, 하단의 불지기 이름을 눌러 이름을 바꿀 수 있다.

앱을 닫아도 연료가 남아 있는 동안 기본 속도로 탄다. 인터넷에 연결한 채 화면을 보고 있으면 2배 속도로 타므로, 성냥의 기본 1시간은 약 30분이 된다. 열기 24에 잔가지가 열린다. 주간 순위는 순위표를 열어 두면 갱신되며 월요일 0시(한국시간)에 새로 시작한다.

## 개발

```sh
npm ci
npm run dev
npm test
npm run build
```

개발 주소에는 `/janbul-campfire/`를 붙인다. Firestore 규칙 검증에는 Java 21 이상을 쓰고 이 저장소에서 다음 명령을 실행한다.

```sh
npx firebase-tools emulators:exec --only firestore --project demo-janbul "npm run test:rules"
```

운영 데이터 없이 화면을 시험하려면 Auth와 Firestore 에뮬레이터를 `demo-janbul`로 실행하고 `VITE_FIREBASE_EMULATOR=1`을 설정해 개발 서버를 연다.

Blender 원본은 `art/campfire-concept.blend`에 있다. 아래 명령으로 GLB와 카메라 데이터를 다시 생성한다. 최초 로딩과 WebGL 미지원 기기는 `public/media`의 렌더 이미지를 사용한다.

```sh
blender -b art/campfire-concept.blend --python tools/export-art.py -- public/media
```

## 배포와 저장

- GitHub Pages는 `main` 브랜치를 빌드하는 `.github/workflows/pages.yml`로 배포한다. Firebase 프로젝트 `janbul-campfire-20261128`의 구글 로그인 허용 도메인은 `mathtjungsw.github.io`다.
- Firestore 규칙이나 색인을 바꾸면 `npx firebase-tools deploy --only firestore --project janbul-campfire-20261128`을 실행한다.
- 서버 시각으로 연료 투입과 화면을 본 시간을 확인한다. 같은 계정이 여러 화면을 열어도 하나의 화면만 추가 시간을 적립한다. 화면이 보이고 연료가 탈 때 약 1분마다 추가 시간을 기록하며, 앱을 닫거나 인터넷을 끊었을 때는 시각 차이만으로 기본 연소를 계산한다. 앱이 갑자기 종료되면 마지막으로 확인한 시각 이후의 추가 시간이 빠질 수 있다.
- 주간 상위 순위와 점수 후보는 순위표를 띄운 동안에만 실시간으로 받는다. 상위 후보 밖의 내 순위는 최대 약 1분 간격으로 새로 계산한다. 순위에는 불지기 이름이 표시된다.
- 개인 운영 기록은 Firestore 서울 리전에 있다. 동일한 구글 계정으로 다시 로그인하면 게임을 이어서 볼 수 있다.
- 저장과 조회에는 Firestore 무료 한도가 적용된다. 무료 한도를 넘으면 저장과 순위 조회가 제한될 수 있다.

[게임 제작 상세계획](DEVELOPMENT_PLAN.md)
