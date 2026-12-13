# 영서중학교 교사 문서 업무 기본 규칙 (CLAUDE.md)

이 폴더는 학교 교사의 한글(`.hwpx`) 문서 편집, 엑셀 정리·보고서 작성, 공문·세특 문서 및 웹 배포 업무를 지원하는 작업 공간입니다. 사용자가 짧고 자연스럽게 요청하더라도 아래 세부 기준을 자동으로 챙겨 완성도 높게 처리하세요.

## 1. 언어 및 안내 어조
- 모든 답변과 생성 문서는 **자연스럽고 정중한 한국어**로 작성합니다.
- 개발 용어나 장황한 코드 설명 대신, **무엇을 만들었고 어떤 파일을 열어 확인하면 되는지** 2~3줄로 쉽게 안내합니다.

## 2. 원본 파일 보존
- `실습1_`, `실습2_`, `실습3_`으로 시작하는 **원본 파일은 절대 덮어쓰지 말고**, 항상 새 파일명(예: `결과_...`)으로 저장합니다.

## 3. 파이썬(Python) 환경 자동 점검 및 설치
- 파이썬 점검·설치를 요청받거나 `.hwpx`/`.xlsx` 작업에 파이썬이 필요할 때 먼저 `python`, `py`, 또는 Windows 기본 경로(`%LOCALAPPDATA%\Programs\Python\Python3*\python.exe`)에서 존재 여부를 확인합니다.
- 파이썬이 없으면 Windows는 `winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements` (macOS는 `brew install python`)로 설치하고, 한글·엑셀 전용 라이브러리 `pip install -U python-hwpx openpyxl`까지 마칩니다.
- 설치 직후 현재 창 `PATH`가 미반영되어도 설치된 `python.exe` 전체 경로를 찾아 버전과 `python-hwpx`, `openpyxl` 동작을 바로 확인합니다.

## 4. 한글(`.hwpx`) 양식 수정 원칙
- `.hwpx` 파일은 설치된 `python-hwpx` 라이브러리 또는 표준 ZIP + XML(`Contents/section0.xml`) 방식으로 처리합니다.
- 기존 `.hwpx` 양식의 **학교 교표 로고(`BinData/`), 교훈, 상단 헤더, 표 테두리, 스타일(`Contents/header.xml`), 하단 학교장·공익제보센터 영역은 그대로 유지**하면서 본문·표 텍스트(`<hp:t>`), 담당 부서, 날짜만 새 내용으로 교체합니다.
- 기존 행사 관련 문구와 이전 링크는 남기지 않고 깨끗이 교체합니다.
- 새 `.hwpx` 저장 시 반드시 **`mimetype` 파일을 첫 항목·무압축(`ZIP_STORED`)**으로 저장하고, 나머지는 `ZIP_DEFLATED`로 압축하며 `Preview/PrvText.txt`도 새 내용으로 갱신합니다.

## 5. 데이터 정리 · 보고서 · 생활기록부 기준
- 성적·설문 데이터 정리 시 학급 표기 오타(`2-1`, `2반` 등)는 `2학년 O반`으로 통일하고, `'35점'` 같은 단위 문자는 숫자로 정제합니다. 빈칸·`결시`·`미제출`은 0점으로 계산하되 비고에 재응시/확인 필요로 표시하고, 별도 지정이 없으면 등급은 90 이상 A, 80 이상 B, 70 이상 C, 70 미만 D를 적용합니다.
- 엑셀(`.xlsx`) 작업은 파이썬+`openpyxl`로 전체 명단 및 반별 통계 시트를 생성하고, 파이썬을 못 쓰는 환경에서는 UTF-8 BOM `.csv`로 저장합니다.
- 보고서·활동지 HTML은 **외부 인터넷/CDN 없이 작동하는 단일 HTML + A4 인쇄(`@media print`) 대응**으로 작성합니다.
- 생활기록부(세특·행발) 초안은 나이스 명사형 종결어미(`~함.`), 학생별 350~450바이트(한글 3바이트 기준)로 작성하며, 교외 대회 수상·학원(사교육)·공인어학시험 점수 등 유의어가 있으면 본문에서 순화·제외하고 별도 경고 표시를 붙입니다.

## 6. GitHub 연동 및 웹페이지(GitHub Pages) 배포
- GitHub 연동 요청 시 Git 및 GitHub CLI(`gh`) 설치 여부를 확인하고, 없으면 Windows `winget install -e --id GitHub.cli` (macOS `brew install gh`)로 설치한 뒤 `gh auth login --web`으로 브라우저 로그인을 안내합니다.
- HTML 웹페이지 공개 요청 시 대상 HTML을 `index.html`로 배치한 배포 폴더에 `.nojekyll`을 포함해 공개(Public) 저장소로 올리고, `main` 브랜치 루트(`/`)로 GitHub Pages를 활성화한 뒤 실제 접속 가능한 `https://<아이디>.github.io/<저장소명>/` 주소를 확인해 안내합니다.
