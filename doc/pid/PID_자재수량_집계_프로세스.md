---
title: PID 시뮬레이터 자재·수량 집계 프로세스
purpose: AI 가 "자재/수량을 이렇게 바꾸고 싶다" 는 요청을 받아 어느 PID 의 어느 라인을 고칠지 안내하기 위한 기준 문서
screen: /simulateup/pidSimulatorUp (src/main/resources/templates/thymeleaf/pid/pidSimulatorUp.html)
engine: src/main/java/com/kyhslam/util/pidSimulatorUp
code_base: git 5ff5945 (2026-12-17 기준)
---

# PID 시뮬레이터 자재·수량 집계 프로세스

## 0. 핵심 요약

1. **자재와 수량은 서로 다른 PID 가 정한다.**
   - 자재: 자재수배 PID `EL_P<블럭>` 의 결과변수 `EL_P<블럭>_n` 의 값 (자재번호)
   - 수량: 블럭번호 PID `<블럭>` 을 `PICK = EL_P<블럭>_n` 으로 실행했을 때의 결과변수 `QTY`
2. **PICK 1개 = 자재 1건 = 블럭 PID 1회 실행.** 자재가 3건이면 블럭 PID 를 3번 따로 실행한다.
3. **합계는 내지 않는다.** PICK 별 수량을 나란히 보여줄 뿐이다. 자재번호가 같은 PICK 이 둘이어도 합치지 않는다.
4. **같은 KEY 는 마지막 값이 이긴다.** 수량을 더하려면 VAL 에 `[$ {QTY}+3 $]` 처럼 직접 적어야 한다.
5. 업무 규칙은 Java 코드가 아니라 **PLM DB 의 PID 로직(VARIANT_D 라인)** 에 있다. 자재나 수량을 바꾸려면 보통 PID 라인을 고친다.

> 확인 방법: `[실행 확인]` 표시는 실제 엔진 클래스(`SimVariant`, `SimUtil`, `PIDBlockQtySimul`)를 DB 없이 메모리 로직으로 돌려 확인한 내용이다. 나머지는 소스를 읽고 정리했다. 예제의 블럭 `X999A` 와 자재번호는 **설명용 가상 값**이며 실제 PID 가 아니다.

---

## 1. 용어와 이름 규칙

| 용어 | 뜻 | 엘리베이터 예 | 선박 예 |
|---|---|---|---|
| 블럭번호 PID | 수량(QTY), 주석(CMT) 등을 계산 | `B181B` | `SH_B181B` |
| 자재수배 PID | 어떤 자재를 쓸지 결정 | `EL_PB181B` | `SH_PB181B` |
| 자재 결과변수 = PICK 키 | 값이 자재번호 | `EL_PB181B`, `EL_PB181B_1` | `SH_PB181B_1` |
| PICK | 지금 어느 자재의 수량을 계산하는지 알려주는 입력값 | `PICK = EL_PB181B_1` | `PICK = SH_PB181B_1` |
| 영업사양 (`elvEnt`) | 공사 사양값 + 실행 중 생긴 결과값 | `EL_ATYP`, `EL_ACAPA` | |
| 결과맵 (`resultMap`) | PID 가 KEY 로 만든 값. 화면의 "최종 OUTPUT" | `QTY`, `CMT` | |
| 전처리 PID | 대상 PID 보다 먼저 실행해 결과를 영업사양에 넣는 PID | 화면의 "추가 조건" 에서 입력 | |
| 하위 PID | KEY 가 `CALL` 인 라인이 부르는 PID | | |

PICK 키로 인정되는 이름은 `EL_P<블럭>` 과 `EL_P<블럭>_숫자` 뿐이다 (`PIDBlockQtySimul.findPicks`). `[실행 확인]`

- 순서: 번호 없는 키가 맨 앞, 그다음 번호순 (`_1`, `_2`, `_10`)
- `EL_PX_1A`, `EL_PX_SIZE` 같은 이름은 자재로 잡히지 않는다.
- `_01` 과 `_1` 은 같은 번호로 보아 하나만 남는다.

---

## 2. 전체 흐름

```mermaid
flowchart TD
    A[공사번호 + 블럭 PID] --> B[영업사양 로드<br/>SimSpecLoader]
    B --> C[전처리 PID 실행<br/>결과를 영업사양에 추가]
    C --> D[자재수배 PID 실행<br/>EL_P블럭]
    D --> E[결과를 영업사양에 추가]
    E --> F[PICK 목록 추출<br/>EL_P블럭, EL_P블럭_n]
    F --> G{PICK 마다 반복}
    G --> H[PICK 을 넣고 블럭 PID 실행]
    H --> I[QTY, CMT 등 결과 저장]
    I --> G
    G --> J[표 출력: 열 = PICK, 행 = KEY]
```

| 단계 | 하는 일 | 코드 |
|---|---|---|
| 1. 공사 찾기 | 공사번호로 공사정보 ouid 조회 (엘리베이터, 선박, 감시반) | `SimSpecLoader.findProject` |
| 2. 영업사양 | 공사정보 테이블 컬럼을 사양값으로 변환. 코드값은 설명값(`DOSCODITM.DES`)으로 치환 | `SimSpecLoader.load` |
| 3. 층 정보 | 층별 PID 이고 층을 입력했으면 그 층의 사양을 사용 | `PIDBlockQtySimul.initVariant` |
| 4. 전처리 | 전처리 PID 결과를 영업사양에 추가 | `SimVariant.appendToElvEnt` |
| 5. **자재 결정** | `EL_P<블럭>` 실행, 결과 전체를 영업사양에 추가 | `PIDBlockQtySimul.runElp` |
| 6. PICK 추출 | 결과변수 이름에서 자재 키만 고름 | `PIDBlockQtySimul.findPicks` |
| 7. **수량 계산** | PICK 마다 블럭 PID 실행 | `PIDBlockQtySimul.run` 의 `for (String pick : picks)` |
| 8. 표시 | QTY 를 첫 행으로 표 출력 | `pidSimulatorUpCalPopUp.html` 의 `render` |

PICK 별 실행은 서로 독립이다. 7단계는 매번 5단계 직후의 영업사양 사본에서 시작하므로 앞 PICK 의 결과가 다음 PICK 에 섞이지 않는다.

### 화면 버튼별 차이

같은 화면이라도 버튼에 따라 결과가 다를 수 있다.

| 항목 | [실행] | 자재수배 PICK 선택 | [수량 계산] 팝업 |
|---|---|---|---|
| API (`/simulateup`) | `GET /simulatePid` | `GET /simulatePidPick` | `GET /calcBlockQty` |
| 진입 클래스 | `PIDSimul` | `PIDPickSimul` | `PIDBlockQtySimul`, 선박은 `PIDShipBlockQtySimul` |
| 자재수배 PID 선행 실행 | **안 함** | 함 (최신) | 함 (최신) |
| PICK | **없음** | 고른 1개 | 전체 반복 |
| 라인별 TRUE/FALSE 확인 | 가능 | 가능 | 불가 (결과값만) |
| 하위 PID 버전 지정 | 적용 | 적용 | **적용 안 됨** (최신) |
| 기준일 실행 | 화면에서 버전을 골라 적용 | 왼쪽과 같음. 자재수배 PID 는 최신 | `asOfDate`: 모든 PID 를 기준일 버전으로 실행, `version` 은 무시 |

- 블럭 PID 를 [실행] 만 누르면 PICK 이 비어서 `PICK = ...` 조건 라인은 모두 FALSE 다. **수량 로직은 PICK 을 선택해서 확인한다.**
- 자재 로직은 `EL_P<블럭>` 을 PID 칸에 넣고 [실행] 하면 라인 단위로 볼 수 있다.

---

## 3. PID 로직의 구조

### 3.1 저장 위치 (PLM DB)

| 테이블 | 내용 |
|---|---|
| `VARIANT_ID` | PID 별 최신 버전 (`LAST_HOUID`) |
| `VARIANT_H` | 버전 헤더: `PID`, `NAME`, `METHOD`(DB/JAVA), `VERSION`(-1 = TEST), `ISFLOORSPEC`, `REG_DATE` |
| `VARIANT_D` | 로직 라인: `ADDR`, `SPEC1~30`, `CON1~30`, `KEY1~20`, `VAL1~20`, `GOTO`, `REMARKS` |

라인은 화면 번호(`NO`)가 아니라 **`DOUID` 순서**로 실행된다 (`SimPidRepository.getLogic`).

### 3.2 라인 1개의 의미

```text
만약 (SPEC1 값이 CON1 에 맞고) 그리고 (SPEC2 값이 CON2 에 맞고) ... 이면
    KEY1 = VAL1, KEY2 = VAL2 ... 를 차례로 저장하고
    GOTO 가 있으면 그 ADDR 로 이동한다
```

- 조건은 전부 AND 다. OR 는 한 CON 안에서 쓰거나(`,A,B`) 라인을 나눈다.
- 조건이 하나도 없는 라인은 항상 실행된다.
- CON 이 빈 칸이면 그 조건은 항상 만족이다. `[실행 확인]`
- 앞 KEY 의 값은 같은 라인의 다음 KEY 와 이후 라인에서 바로 쓸 수 있다. `[실행 확인]`

### 3.3 제어 흐름 `[실행 확인]`

| 표기 | 동작 |
|---|---|
| `ADDR = #` | 주석 라인. 실행하지 않는다 |
| `GOTO = L9` | 조건이 **만족한 라인에서만** 이동. `ADDR = L9` 라인까지 건너뛰고 그 라인부터 다시 실행 |
| `GOTO = STOP` | **현재 PID 만** 끝낸다. CALL 한 상위 PID 는 계속 실행된다 |
| `KEY = CALL`, `VAL = PID명` | 하위 PID 를 실행하고 결과를 모두 합친다. 같은 KEY 는 하위 PID 값으로 덮어쓴다 |
| `KEY = OUTPUT` | 출력할 변수 선언. 화면에는 `OUTPUT...` 내부 키로 저장된다 |

주의:

- GOTO 는 **아래로만** 갈 수 있다. 위쪽 ADDR 이나 없는 ADDR 을 적으면 나머지 라인이 모두 "미실행" 이 된다. 오류 표시는 없다.
- CALL 대상 PID 가 없거나 실패해도 상위 PID 는 계속 실행된다. 결과값만 조용히 빠진다.
- CALL 깊이는 최대 30 이다.

### 3.4 SPEC 값을 읽는 곳

| SPEC | 값의 출처 |
|---|---|
| `PICK`, `PARTNO`, `REALPART`, `G_L_CODE`, `B_NO`, `PARAM1~3` | 부품정보(`partInfo`). **시뮬레이터는 PICK 만 채운다** |
| `[$ 식 $]` | 식을 계산한 값 |
| `XXX_CODE_NAME` | 특성값의 이름 |
| 그 외 | 영업사양. 앞에서 실행된 PID 와 라인의 결과 포함 |

`{PICK}` 은 쓸 수 없다. 중괄호 참조는 영업사양에서만 찾으므로 빈 값이 된다. PICK 은 SPEC 칸에서만 비교한다. `[실행 확인]`

---

## 4. CON 조건 문법 `[실행 확인]`

영업사양 값이 비어 있으면 `N` 으로 보고 비교한다 (`BLANK`, `!BLANK`, `ISNUMBER` 제외). 대소문자는 구분한다. 구현: `SimUtil.compareData`, `SimBomComputeOps`.

| CON | 뜻 | 비고 |
|---|---|---|
| `A` | A 와 같음 | 문자 비교라 `1` 과 `1.0` 은 다르다 |
| `,A,B` | A 또는 B | **맨 앞 콤마 필수.** `A,B` 는 글자 "A,B" 와 비교한다 |
| `!A` | A 가 아님 | |
| `!(A,B)` | A 도 B 도 아님 | 괄호 안에 **공백 금지.** `!(A, B)` 는 B 를 걸러내지 못한다. 괄호 없는 `!A,B` 도 틀린 표기다 |
| `?AB?` | AB 를 포함 | |
| `,?AB?,C` | AB 포함 또는 C | |
| `!?AB?` | AB 를 포함하지 않음 | |
| `>10`, `>=10`, `<10`, `<=10` | 숫자 비교 | 값이 비었거나 `N` 이면 거짓. 숫자가 아니면 오류 로그를 남기고 거짓 |
| `>10,<=20` | 10 초과 그리고 20 이하 | 부등호에서 콤마는 AND |
| `<10\|>20` | 10 미만 또는 20 초과 | |
| `N` | 값이 N 이거나 비어 있음 | |
| `!N` | 값이 있고 N 이 아님 | |
| `BLANK` / `!BLANK` | 완전히 빈 값 / 빈 값 아님 | 값이 `N` 이면 `!BLANK` 는 참 |
| `ISNUMBER` | 숫자 | |

CON 에도 `{사양}` 과 `[$ 식 $]` 을 쓸 수 있다. 예: `>[$ {EL_ACAPA}/100 $]`

---

## 5. VAL 값과 계산식 문법 `[실행 확인]`

- `{EL_AFQ}`: 그 시점의 값으로 치환한다.
- `[$ 식 $]`: 식을 계산한다. **감싸지 않으면 계산하지 않는다.** `{EL_Q}*2` 는 글자 `4*2` 가 된다.
- 연산자 `+ - * / %`, 비교 `> < >= <= = !=`, 함수 `IF`, `MAX`, `min`, `round`, `ceiling`, `FLOOR`, `ABS`, `SQRT` 등을 쓴다.

| 주의할 점 | 설명 | 쓰는 법 |
|---|---|---|
| **대문자 N 은 0 으로 바뀐다** | 계산 전에 식의 모든 `N` 을 `0` 으로 바꾼다. 그래서 `MIN`, `ROUND`, `CEILING` 은 오류가 난다 | 함수는 **소문자**로: `min`, `round`, `ceiling` |
| **자릿수 인자가 1 크다** | `round(2.55,1)` = 3, `round(2.55,2)` = 2.6. `ceiling`, `floor` 도 같다 | 정수로 만들려면 `1`, 소수 1자리는 `2` |
| **유효숫자는 7자리** | `1234567*11` = 13580240, `123456789+1` = 123456800 | 7자리를 넘는 정밀 계산에 쓰지 않는다 |
| 빈 값 곱셈 | `[$ {X}*2 $]` 에서 X 가 없으면 오류가 나고, 식 문자열 `[$ *2 $]` 이 결과로 저장된다 | 앞 라인에서 값을 0 으로 초기화 |
| 빈 값 덧셈 | `[$ {QTY}+3 $]` 에서 QTY 가 없으면 `+3` = 3 으로 계산된다 | 그래도 초기화를 권장 |
| 0 나누기 | 오류. 식 문자열이 결과로 남는다 | SPEC 조건으로 0 을 먼저 거른다 |

결과의 QTY 칸에 `[$` 가 보이면 계산식 오류다.

---

## 6. 전체 예제 `[실행 확인]`

가상 블럭 `X999A`, 영업사양: `EL_ATYP=MRL`, `EL_ACAPA=1000`, `EL_AFQ=12`

**자재수배 PID `EL_PX999A`**

| 라인 | SPEC1 / CON1 | SPEC2 / CON2 | KEY1 | VAL1 |
|---|---|---|---|---|
| 1 | EL_ATYP / MRL | | EL_PX999A_1 | 10012345 |
| 2 | EL_ATYP / MRL | EL_ACAPA / >=1000 | EL_PX999A_2 | 10067890 |

**블럭번호 PID `X999A`**

| 라인 | SPEC1 / CON1 | SPEC2 / CON2 | KEY1 | VAL1 |
|---|---|---|---|---|
| 1 | PICK / EL_PX999A_1 | | QTY | {EL_AFQ} |
| 2 | PICK / EL_PX999A_2 | | QTY | [$ {EL_AFQ}*2 $] |
| 3 | PICK / EL_PX999A_2 | EL_ACAPA / >=1000 | QTY | [$ {QTY}+4 $] |
| 4 | | | CMT | TYPE {EL_ATYP} |

**결과**

| KEY | EL_PX999A_1 (10012345) | EL_PX999A_2 (10067890) |
|---|---|---|
| QTY | 12 | 28 (12×2 = 24, 라인 3 에서 +4) |
| CMT | TYPE MRL | TYPE MRL |

`EL_ACAPA=900` 이면 자재 라인 2 가 FALSE 라 `EL_PX999A_2` 열 자체가 없어진다.

---

## 7. 어디를 고쳐야 하나

### 7.1 요청별 수정 위치

| 사용자의 요청 | 고칠 PID | 고칠 칸 |
|---|---|---|
| 자재번호를 바꾼다 | `EL_P<블럭>` | KEY 가 `EL_P<블럭>_n` 인 라인의 VAL |
| 자재가 나오는 조건을 바꾼다 | `EL_P<블럭>` | 그 라인의 SPEC / CON |
| 자재를 새로 추가한다 | `EL_P<블럭>` **과** `<블럭>` 둘 다 | 새 번호 KEY 라인 + 그 PICK 의 QTY 라인 |
| 자재를 없앤다 | `EL_P<블럭>` | 라인을 `ADDR = #` 처리하거나 조건 수정. 블럭 PID 의 해당 PICK 라인도 정리 |
| 수량을 바꾼다 | `<블럭>` | `PICK = 해당 키` 이고 KEY 가 `QTY` 인 라인의 VAL |
| 특정 사양일 때만 수량을 바꾼다 | `<블럭>` | 기본 QTY 라인 **아래에** 조건 라인 추가 |
| 주석을 바꾼다 | `<블럭>` 또는 주석 PID | KEY 가 `CMT` 인 라인 |
| 여러 블럭에 공통인 계산을 바꾼다 | CALL 하위 PID | 먼저 이 PID 를 쓰는 다른 PID 를 확인 (화면의 Graphify) |
| 영업사양 값 자체가 틀렸다 | PID 가 아님 | 공사 영업사양 데이터 |
| JAVA 방식 PID 의 결과를 바꾼다 | Java 소스 | `SimPIDJavaMethod` 의 PID 이름과 같은 메서드. PLM 원본도 함께 수정해야 한다 |

### 7.2 실제 원인 라인 찾기

QTY 를 만드는 라인이 여럿이면 다음 순서로 찾는다.

1. 블럭 PID 를 [실행] 하고 "자재수배 PICK" 에서 해당 자재를 고른다.
2. `TRUE` 필터를 켜고 KEY 에 `QTY` 가 있는 라인을 찾는다.
3. **맨 아래쪽 TRUE 라인**이 최종값을 정한다. 값이 `{QTY}` 를 참조하면 위쪽 라인도 함께 본다.
4. QTY 라인 뒤에 CALL 라인이 있으면 하위 PID 가 QTY 를 덮어썼는지 본다 (라인 상세의 "resultMap").
5. VAL 에 다른 변수가 있으면 "사양 출처" 로 그 변수를 만든 PID 를 찾는다.

화면 툴팁의 "영업사양값" 은 **PID 실행이 끝난 뒤의 값**이다. 비교 당시 값과 다를 수 있다. 비교 시점의 값은 플레이그라운드(`/simulplay/pidSimulPlayGround`)에서 확인한다.

### 7.3 증상별 진단

| 증상 | 원인 | 확인 및 수정 |
|---|---|---|
| 자재 열이 아예 없다 | 자재 라인이 FALSE 이거나 미실행, 또는 KEY 이름 규칙이 다름 | `EL_P<블럭>` 의 조건, GOTO, KEY 이름 |
| 자재 열은 있는데 값이 모두 공백 | 자재번호가 빈 값. 수량이 계산돼도 팝업이 열 전체를 숨긴다 | `EL_P<블럭>` 의 VAL |
| QTY 가 `-` | 이 PICK 에 맞는 QTY 라인이 블럭 PID 에 없음 | 블럭 PID 에 `PICK = 키` 라인 추가 |
| QTY 가 `[$ ... $]` | 계산식 오류 | 5장 주의사항 |
| QTY 가 `4*2` 같은 글자 | `[$ $]` 누락 | VAL 을 감싼다 |
| 예상보다 작다 (더해지지 않음) | 뒤 라인이 덮어씀 | VAL 을 `[$ {QTY}+n $]` 로 |
| 예상보다 크다 | 자재수배 또는 전처리 PID 가 남긴 `QTY` 에서 누적이 시작됨 | 블럭 PID 첫 라인에 `QTY = 0` |
| 뒤 라인이 전부 미실행 | GOTO 대상이 없거나 위쪽이거나, STOP | GOTO / ADDR |
| 조건이 맞아 보이는데 FALSE | CON 문법, 공백, 대소문자 | 4장 |
| [실행] 에서만 수량이 안 나온다 | PICK 이 없음 | PICK 을 선택해 실행 |
| [실행] 과 [수량 계산] 값이 다르다 | 하위 PID 버전 지정은 수량 계산에 적용되지 않음 | 2장의 버튼별 차이 |
| CMT 등이 팝업에서 안 보인다 | "값이 다른 행만" 이 기본으로 켜져 있음 | 체크 해제 |
| `PARTNO` 조건 라인이 항상 FALSE | 시뮬레이터는 부품정보 중 PICK 만 채움 | 실제 BOM 에서 확인 |

라인 안의 계산 오류는 화면에 나오지 않는다. 기본 설정에서는 서버 콘솔의 `[PID-ERROR]` 를 본다. `pid.simul.errorlog=true` 면 콘솔 대신 `variant_errorlog` 테이블에 저장된다.

---

## 8. 로직 작성 패턴 `[실행 확인]`

표기: `SPEC=CON | KEY=VAL | GOTO`

**P1. 자재 추가 (반드시 두 PID 를 함께 수정)**

```text
EL_PX999A :  EL_ATYP=MRL           | EL_PX999A_4=10055555
X999A     :  PICK=EL_PX999A_4      | QTY=1
```

`EL_PX999A` 만 고치면 자재 열은 생기지만 QTY 가 없다.

**P2. 기본 수량 + 조건부 추가** (기본 라인이 반드시 위)

```text
PICK=EL_PX999A_2                        | QTY=[$ {EL_AFQ}*2 $]
PICK=EL_PX999A_2, EL_ACAPA=>=1000       | QTY=[$ {QTY}+4 $]
```

**P3. 여러 자재에 같은 수량**

```text
PICK=,EL_PX999A_1,EL_PX999A_2           | QTY=3
```

**P4. 둘 중 하나 (IF / ELSE)**

```text
EL_AFQ=>10        | QTY=2 | GOTO END
(조건 없음)       | QTY=1
ADDR=END          (빈 라인)
```

**P5. 상한, 올림**

```text
QTY=[$ min({EL_AFQ},10) $]
QTY=[$ ceiling({EL_AFQ}/5,1) $]      12/5 = 2.4 → 3
```

**P6. 하위 PID 결과 사용** (CALL 이 먼저, 사용은 그다음 KEY 또는 라인)

```text
CALL=X999A_SUB, QTY=[$ ceiling({SUB_QTY},1) $]
```

**P7. 누적 전 초기화**

```text
(조건 없음)       | QTY=0
EL_ATYP=MRL       | QTY=[$ {QTY}+1 $]
EL_ACAPA=>=1000   | QTY=[$ {QTY}+2 $]
```

---

## 9. 실제 BOM 과 다른 점

시뮬레이터의 수량 계산은 실제 블럭 BOM 수배(`util/simulate/BlockSubaeManager.findBom`)와 완전히 같지 않다. 시뮬 결과가 맞아도 실제 BOM 에 안 나올 수 있다.

| 항목 | 시뮬레이터 [수량 계산] | 블럭 BOM 수배 |
|---|---|---|
| PICK 목록 | `EL_P<블럭>` 결과변수 이름에서 추출 | `BLOCKNO$SF.PICK1~33` 에 등록된 것만 |
| 수량 PID | 블럭번호와 같은 이름의 PID | `BLOCKNO$SF.QTYn` 에 적힌 PID 또는 고정값 |
| 주석 | 블럭 PID 의 CMT. API 에 `pickCmt=true` 를 주면 `CMTn` PID 실행 (팝업은 이 값을 보내지 않음) | `BLOCKNO$SF.CMTn` |
| 자재 검증 | 없음 | 자재마스터에 있고, 블럭이 같고, 상태가 Active, 버전이 wip 가 아니어야 함 |
| 부품정보 | PICK 만 | PARTNO, G_L_CODE, B_NO 등 포함 |
| 하위 자재 | 계산 안 함 | 하위 자재의 수량과 주석 PID 도 계산 |

따라서 **자재를 새로 추가할 때는** PID 두 개 외에 `BLOCKNO$SF` 의 PICKn/QTYn 등록과 자재마스터 상태도 확인하도록 안내한다.

---

## 10. 코드 수정 안내 (개발자용)

### 10.1 원칙

- 엔진(`util/pidSimulatorUp`)은 PLM 원본(`dyna.plmetc.variant`)을 옮긴 것이다. 여기를 고치면 **PLM 실제 결과와 시뮬 결과가 달라진다.** 자재/수량 요청을 엔진 수정으로 풀지 않는다.
- 이 패키지는 기능을 추가할 때 기존 클래스를 고치지 않고 별도 클래스를 만드는 관례를 따른다 (`PIDPickSimul`, `PIDBlockQtyOverrideSimul` 등).
- 시뮬레이터는 PID 로직을 DB 에 저장하지 않는다. 쓰기는 오류 로그뿐이고 기본은 꺼져 있다.

### 10.2 바꾸려는 내용별 파일

| 바꾸려는 것 | 파일 / 위치 |
|---|---|
| 팝업 표, QTY 첫 행, 공백 열 처리 | `pidSimulatorUpCalPopUp.html`: `render`, `FIRST_KEY`, `noPart` |
| [수량 계산] 에 넘기는 조건 | `pidSimulatorUp.html`: `runBlockQty` |
| PICK 목록과 PICK 실행 | `pidSimulatorUp.html`: `syncPickRow`, `runWithPick` / `PIDPickSimul` |
| 라인 표, 최종 OUTPUT | `pidSimulatorUp.html`: `toRows`, `renderTable`, `showFinal` |
| PICK 추출 규칙 | `PIDBlockQtySimul.findPicks` (선박, 기준일 비교 화면도 공용) |
| 수량 계산 순서 | `PIDBlockQtySimul.run`. **`PIDShipBlockQtySimul`, `PIDBlockQtyOverrideSimul` 에도 같은 흐름이 복사돼 있으니 함께 수정** |
| 자재별 합계 추가 | 현재 없음. 응답의 `runs[].pickValue` 로 묶어 `resultMap.QTY` 를 더하는 로직을 새로 만든다. QTY 가 숫자인지 확인 필요 |
| 조건 비교, 계산식 | `SimUtil.compareData`, `SimBomComputeOps`, `SimUtil.calculate` (수정 비권장) |
| 라인 실행, CALL, GOTO | `SimVariant.calcVariantPID`, `calcResultValues` (수정 비권장) |
| API 파라미터 | `PIDSimulatorUpController.calcBlockQty` → `PIDSimulatorUpService.calcBlockQty` |

### 10.3 calcBlockQty 응답 구조

```json
{
  "type": "ELV",
  "blockPid": "X999A",
  "elpPid": "EL_PX999A",
  "elpResultMap": { "EL_PX999A_1": "10012345", "EL_PX999A_2": "10067890" },
  "runs": [
    { "pick": "EL_PX999A_1", "pickValue": "10012345", "resultMap": { "QTY": "12", "CMT": "TYPE MRL" }, "error": null },
    { "pick": "EL_PX999A_2", "pickValue": "10067890", "resultMap": { "QTY": "28", "CMT": "TYPE MRL" }, "error": null }
  ],
  "warnings": []
}
```

자재 = `runs[].pickValue`, 수량 = `runs[].resultMap.QTY` 이다.

### 10.4 "AI 로직 작성 도우미" 기능을 만들 때 (미구현, 설계 제안)

이미 있는 것:

| 필요 기능 | 사용할 API |
|---|---|
| PID 라인 읽기 | `GET /simulplay/pidLogic?pid=&version=` |
| 고친 라인을 DB 저장 없이 실행 | `POST /simulplay/simulate` (본문 `PlaygroundRequest`, `rows` = 수정본 전체 라인) |
| 현재 자재/수량 | `GET /simulateup/calcBlockQty` |
| 공사에서 쓰는 영업사양 추출 | `POST /simulateup/blockQtyCompare/extract` |

부족한 것:

1. **플레이그라운드는 PICK 을 넣지 못한다.** 부품정보 없이 실행하므로 `PICK = ...` 라인이 모두 FALSE 다. 수정한 수량 로직을 지금은 검증할 수 없다.
2. **한 번에 PID 1개만 수정본으로 바꿀 수 있다.** 자재 추가는 `EL_P<블럭>` 과 `<블럭>` 을 함께 고쳐야 한다.

제안:

1. `PlaygroundPidRepository` 처럼 `SimPidRepository` 를 상속하되, `Map<PID, List<PlaygroundRow>>` 로 여러 PID 의 수정본을 받는 저장소를 만든다.
2. `pidSimulatorUp` 패키지에 수정본용 수량 계산 클래스를 새로 만든다. `PIDBlockQtyOverrideSimul` 처럼 `initVariant`, `runElp`, `findPicks` 를 재사용하고 위 저장소를 `SimContext` 에 넣는다.
3. 흐름: 현재 수량 계산 → AI 가 수정안 작성 → 수정본으로 수량 계산 → **PICK 별 전후 비교** → 사용자가 확인 후 PLM 에 직접 반영.
4. AI 가 제안한 라인은 실행 전에 12장의 점검표로 자동 검사한다.

---

## 11. AI 답변 규칙

### 11.1 먼저 확인할 정보

1. 공사번호와 블럭 PID
2. 바꾸려는 것: 자재 / 자재 조건 / 수량 / 주석
3. 대상 PICK 키 또는 자재번호
4. 적용 조건 (특성코드와 값)
5. 현재 로직 라인 (`EL_P<블럭>`, `<블럭>`, 관련 하위 PID)

**현재 로직을 보지 못했으면 라인 번호를 지어내지 않는다.** 로직을 요청하거나, 찾는 방법(7.2)을 안내한다. 특성코드와 자재번호도 추측하지 않는다.

### 11.2 답변 형식

```text
[수정 위치]  PID / 라인(ADDR) / 칸
[변경 전]    SPEC, CON, KEY, VAL
[변경 후]    SPEC, CON, KEY, VAL
[이유]       이 라인이 결과를 정하는 근거
[영향]       다른 PICK, 이 PID 를 CALL 하는 다른 PID
[확인 방법]  공사번호, PICK, 예상 QTY
```

### 11.3 프로그램 연동용 JSON (제안)

라인 필드명은 `PlaygroundRow` 와 같다.

```json
{
  "target": "QTY",
  "changes": [
    {
      "pid": "X999A",
      "action": "insertAfter",
      "anchorDouid": "기준 라인의 douid",
      "row": {
        "addr": null,
        "spec": ["PICK", "EL_ACAPA"],
        "con": ["EL_PX999A_2", ">=1000"],
        "key": ["QTY"],
        "val": ["[$ {QTY}+4 $]"],
        "gotoAddr": null,
        "remarks": "1000kg 이상 4개 추가"
      },
      "reason": "기본 수량 라인 아래에서 누적"
    }
  ],
  "expected": [{ "pick": "EL_PX999A_2", "before": "24", "after": "28" }],
  "needsConfirm": []
}
```

### 11.4 질문과 답변 예 (6장의 가상 블럭 기준)

**Q1. 1000kg 이상일 때 두 번째 자재를 4개가 아니라 6개 더 넣고 싶어.**
A. `X999A` 라인 3 의 VAL1 을 `[$ {QTY}+4 $]` 에서 `[$ {QTY}+6 $]` 으로 바꾼다. 자재는 그대로이므로 `EL_PX999A` 는 고치지 않는다. 예상 QTY: 28 → 30.

**Q2. 두 번째 자재를 800kg 이상부터 나오게 해줘.**
A. 자재가 나오는 조건이므로 `EL_PX999A` 라인 2 의 CON2 를 `>=1000` 에서 `>=800` 으로 바꾼다. 수량의 +4 조건(`X999A` 라인 3)은 1000 그대로다. 이것도 800 으로 바꿀지 사용자에게 확인한다.

**Q3. 자재를 새로 추가했는데 수량이 안 나와.**
A. `X999A` 에 그 PICK 의 QTY 라인이 없는지 먼저 본다. `PICK = EL_PX999A_4 | QTY = 1` 같은 라인을 추가한다. 실제 BOM 에도 나오려면 `BLOCKNO$SF` 의 PICK/QTY 등록도 필요하다.

**Q4. 수량 라인을 두 개 만들었는데 합쳐지지 않아.**
A. 같은 KEY 는 마지막 값이 덮어쓴다. 두 번째 라인의 VAL 을 `[$ {QTY}+추가수량 $]` 으로 바꾼다.

**Q5. `[$ MIN({EL_AFQ},10) $]` 이 계산되지 않아.**
A. 식의 대문자 `N` 이 0 으로 바뀌어 함수 이름이 깨진다. 소문자 `min` 으로 바꾼다.

**Q6. 같은 자재가 두 열로 나와. 합계를 보여줘.**
A. PID 로직 문제가 아니다. 화면에 합산 기능이 없다. 10.2 의 "자재별 합계 추가" 에 해당하는 개발 건이다.

---

## 12. 수정안 점검표

- [ ] 자재 문제와 수량 문제를 구분했고, 맞는 PID 를 골랐다
- [ ] 자재를 추가했다면 두 PID 를 모두 고쳤고, 이름이 `EL_P<블럭>_숫자` 다
- [ ] PICK 값과 자재 KEY 의 철자가 정확히 같다
- [ ] 조건부 라인이 기본 라인보다 아래에 있다
- [ ] 누적 라인은 `{QTY}` 를 참조하고, 앞에 초기값이 있다
- [ ] 계산식을 `[$ $]` 로 감쌌고, 함수 이름에 대문자 N 이 없다
- [ ] 반올림 자릿수 인자를 (소수 자릿수 + 1) 로 적었다
- [ ] OR 조건은 콤마로 시작하고, `!( )` 안에 공백이 없다
- [ ] GOTO 대상 ADDR 이 아래쪽에 있다
- [ ] 추가한 라인이 앞 라인의 GOTO / STOP 때문에 건너뛰어지지 않는다
- [ ] 뒤쪽 라인이나 CALL 이 같은 KEY 를 다시 덮어쓰지 않는다
- [ ] 조건이 맞는 공사와 맞지 않는 공사 양쪽으로 전후 수량을 비교했다
- [ ] 하위 PID 를 고쳤다면 이를 CALL 하는 다른 PID 를 확인했다
