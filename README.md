# Quality Harness

이 하네스는 설계, 지시, 리뷰, 강제 규칙, 테스트 체크리스트를 한 번에 묶는 로컬 품질 게이트다.
외부 패키지 설치 없이 Node.js만으로 실행되는 정적 검사 스크립트와, 사람이 반드시 남겨야 할 설계/리뷰/테스트 증거 템플릿을 같이 제공한다.

## 빠른 실행

GitHub에서 전역 설치:

```bash
npm install -g github:r2gul4r/checklist_vibe
```

프로젝트에 기본 설정과 템플릿 생성:

```bash
checklist-vibe --init
```

검사 실행:

```bash
checklist-vibe
```

설치 없이 GitHub에서 바로 실행:

```bash
npx github:r2gul4r/checklist_vibe --init
npx github:r2gul4r/checklist_vibe
```

이 폴더를 직접 내려받아 실행할 수도 있다.

```bash
node scripts/quality-harness.mjs --root examples/good-project --config harness.config.json
```

패키지 스크립트로 묶을 때:

```json
{
  "scripts": {
    "quality:harness": "node scripts/quality-harness.mjs --config harness.config.json"
  }
}
```

예제 프로젝트 검증:

```bash
npm run check:example
```

## 무엇을 강제하나

- 설계: `harness.config.json`의 레이어, 의존 방향, SSOT 경로, 디렉터리 위계 검사.
- 지시: 에러 삼킴, `as any`, `as unknown as`, 과한 중첩, 긴 함수/파일, 새 util/type/shape 위치 위반 검사.
- 리뷰: 순환 의존성, 경계 위반, wildcard re-export, 주석 처리된 코드, fan-in/fan-out 집중, 전역 mutable 상태 경고.
- 강제: `tsconfig` strict, ESLint 필수 규칙 존재, max-depth/complexity/max-lines 계열 규칙 존재 검사.
- 테스트: edge case 용어 고정, assertion 존재, snapshot 위주 테스트 금지, 내부 구현 mocking 금지.

## 체크리스트 매핑

| 항목 | 하네스 장치 |
| --- | --- |
| a-1 모듈/레이어 경계 | `architecture.layers`와 import boundary 검사 |
| a-2 lint 의존성 관리 | ESLint 필수 규칙 확인 + import boundary/cycle 검사 |
| a-3 SSOT | `architecture.ssot` 경로 외 util/type/shape 생성 실패 처리 |
| a-4 디렉터리 위계 | layer path glob으로 의존 방향을 눈에 보이게 고정 |
| b-1 에러 삼킴 금지 | empty catch, fallback-only catch 검사 |
| b-2 과한 중첩 금지 | `limits.maxDepth`와 guard clause 템플릿 |
| b-3 함수/파일 상한 | `maxFunctionLines`, `maxFileLines`, `maxComplexity` 검사 |
| b-4 edge/side-effect 우선 테스트 | 테스트 이름/본문의 edge term과 assertion 검사 |
| b-5 새 helper/shape 전 확인 | SSOT 위반 검사 + `templates/implementation-prompt.md` 증거란 |
| c-1 중복/죽은 코드 | wildcard re-export, 주석 처리 코드 검사 |
| c-2 삼킨 에러 | catch block 검사 |
| c-3 숨은 결합/전역 상태 | cycle, fan-in/out, top-level mutable state 검사 |
| c-4 re-export 정리 | `export * from` 실패 처리 |
| c-5 fan-in/out 집중 | `limits.maxFanIn`, `limits.maxFanOut` 검사 |
| d-1 strict 타입 | `tsconfig` strict + forbidden cast 검사 |
| d-2 순환/경계 CI 실패 | 스크립트 non-zero exit |
| d-3 complexity/max-depth/max-lines | 스크립트와 ESLint 필수 규칙 |
| e-1 행동 검증 | assertion 존재, snapshot 위주 테스트 금지 |
| e-2 mock 외부 경계만 | local internal module mock 실패 처리 |
| e-3 edge case 고정 | required edge terms 검사 |
| e-4 테스트용 방어 코드 금지 | review gate 템플릿의 production-diff 증거란 |

## CI 예시

```yaml
name: quality-harness
on: [push, pull_request]
jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - run: node scripts/quality-harness.mjs --config harness.config.json
```

## 한계

이 하네스는 설치 없이 동작하도록 AST 파서 대신 보수적인 정적 휴리스틱을 쓴다.
프로젝트가 이미 ESLint, TypeScript, dependency-cruiser, eslint-plugin-boundaries를 쓰고 있다면 이 하네스를 CI의 1차 게이트로 두고, 기존 도구를 더 정밀한 2차 게이트로 연결하는 편이 좋다.
