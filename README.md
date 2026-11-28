# 잔불

작은 성냥불을 지피고 한동안 닫아 두었다가 다시 돌아오는 모바일 3D 방치형 게임이다.

**[게임 열기](https://mathtjungsw.github.io/janbul-campfire/)**

안드로이드 크롬에서 주소를 열고 **구글로 로그인**을 누른다. 홈 화면에서 바로 열려면 크롬 메뉴에서 설치한다. 접속할 때 연료 버튼 한 번으로 불씨를 지핀다. 첫 연료는 1시간 동안 타고, 열기 24에 마른 잔가지가 열린다. 최종 단계까지 걸리는 최소 시간은 58시간이다. 주간 순위는 월요일 0시(한국시간)에 시작한다.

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
- 서버 시각으로 연료 투입을 승인하고, 같은 기록에 동시에 쓰는 요청은 문서 버전 조건으로 막는다. 연소 중에는 서버에 반복 쓰기를 하지 않는다. 랭킹은 열었을 때 필요한 순위 후보를 조회하고, 화면 내에서 2분간 재사용한다.
- 순위에는 기기나 구글 계정 이름 대신 불지기 별명이 표시된다. 개인 운영 기록은 Firestore 서울 리전에 있다. 동일한 구글 계정으로 다시 로그인하면 게임을 이어서 볼 수 있다.
- 저장과 조회에는 Firestore 무료 한도가 적용된다. 무료 한도를 넘으면 저장과 순위 조회가 제한될 수 있다.

[게임 제작 상세계획](DEVELOPMENT_PLAN.md)
