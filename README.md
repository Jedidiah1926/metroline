# 지하철 노선도 편집기

`index.html` 하나로 돌아가는 노선도 편집기입니다. 이 파일은 `src/`의 TypeScript로 만들기 때문에 직접 고치지 마세요.

```bash
npm install
npm run dev     # 고칠 때마다 index.html을 다시 만들고 http://localhost:8000 에서 보여 줍니다
npm run build   # 타입을 검사하고 index.html을 만듭니다
npm run check   # 타입과 코드 모양을 검사합니다
```

`src/`를 고쳤다면 `npm run build`로 새로 만든 `index.html`도 함께 커밋하세요.

| 파일 | 내용 |
| --- | --- |
| `types.ts` | 지도 데이터의 모양 |
| `state.ts` | 화면이 함께 쓰는 상태, 되돌리기 |
| `geometry.ts`, `snap.ts`, `riders.ts` | 곡선 계산, 맞춤, 노선을 따라 움직이는 역 |
| `haul.ts` | 역을 지나는 노선과 함께 옮기기 |
| `stations.ts` | 환승역 만들기, 이름 자리 잡기 |
| `align.ts` | 갈라지는 노선의 모서리 높이 맞추기 |
| `pattern.ts` | 갈라지는 점선·철도 무늬 그리기 |
| `straight.ts` | 각도를 지키며 꼭짓점 옮기기, 45°로 펴기 |
| `bundle.ts` | 같은 길을 달리는 노선을 나란히 벌리고 순서를 정하기 |
| `render.ts`, `text.ts`, `icons.ts` | 지도 그리기 |
| `express.ts` | 본선 옆을 달리는 급행과 정차역 |
| `links.ts` | 다른 역끼리 잇는 환승통로 |
| `thru.ts` | 직통 운전 구간 둘레의 띠 |
| `transfer.ts` | 환승 노선을 짧은 선과 번호로 표시하기 |
| `legend.ts` | 범례 그리기, 범례 안의 항목 옮기고 고치기 |
| `pointer.ts`, `keyboard.ts`, `tools.ts`, `edit.ts` | 마우스·터치·키보드 조작 |
| `panel.ts`, `actions.ts`, `popup.ts`, `mapmenu.ts` | 오른쪽 패널과 메뉴 |
| `load.ts`, `storage.ts`, `exporting.ts` | 불러오기, 저장, 내보내기 |
| `shape.ts` | 동그라미로 만들기, 구간 나누기, 노선 번호 달기 |
| `samples.ts`, `pohang.json` | 내장된 예시 지도 |
| `metro.ts` | 환승 노선으로 고를 수 있는 수도권 노선 |
