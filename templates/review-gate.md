# Review Gate

## 중복/죽은 코드

- 기존 코드를 대체했는가:
- 남은 중복 코드:
- 주석 처리 코드:

## 에러 처리

- 빈 catch:
- fallback-only catch:
- 경계 밖 방어코드:

## 결합

- 순환 의존:
- 초기화 순서 의존:
- 전역 mutable 상태:
- 숨은 side effect:
- fan-in/fan-out 집중:

## Export

- wildcard re-export:
- public surface 변경:
- barrel 파일 정리:

## 타입

- `as any`:
- `as unknown as`:
- 암묵 계약을 드러낸 타입/JSDoc:

## 테스트

- 문자열/스냅샷만 검증한 테스트:
- 내부 구현 mock:
- edge case 고정:
- 테스트 통과용 production 방어코드:
