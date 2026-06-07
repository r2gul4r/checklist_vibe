# Test Plan Gate

테스트는 happy path 전에 실패와 경계부터 고정한다.

## Required Cases

- Empty input:
- Null or undefined:
- Boundary value:
- Failure path:
- Concurrent or repeated call:
- Side effect:

## Assertion Rule

- 출력 문자열 자체보다 관찰 가능한 행동, 상태 변화, 호출 결과, 저장 결과를 검증한다.
- Mock은 외부 경계에만 둔다.
- 내부 helper, mapper, private branch는 직접 mock하지 않는다.
- 테스트를 통과시키기 위해 production 코드에 의미 없는 fallback을 넣지 않는다.
