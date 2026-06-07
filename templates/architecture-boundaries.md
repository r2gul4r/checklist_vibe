# Architecture Boundaries

## 레이어

| Layer | Path | May import |
| --- | --- | --- |
| shared | `src/shared/**` | shared |
| domain | `src/domain/**` | domain, shared |
| application | `src/application/**` | application, domain, shared |
| infrastructure | `src/infrastructure/**` | infrastructure, application, domain, shared |
| interface | `src/interface/**` | interface, application, domain, shared |

## SSOT

- Types: `src/domain/**`, `src/application/ports/**`, `src/shared/types/**`
- Utils: `src/shared/utils/**`
- Shapes/contracts/schemas: `src/shared/shapes/**`

## 설계 전 확인

- 새 모듈이 어느 레이어에 속하는지 먼저 정한다.
- 새 import가 위 표의 방향을 거스르지 않는지 확인한다.
- 새 type, util, shape가 이미 SSOT에 있는지 검색한다.
- 새 디렉터리가 의존 방향을 눈으로 보여주는지 확인한다.
