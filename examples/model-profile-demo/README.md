# 3D 모델 & 프로필 아이콘 샘플 팩 (`model-profile-demo`)

`bedrock-baked-ui`에 새로 추가된 **3D 플레이어/몹/커스텀 Geo 렌더링**과 **플레이어 프로필 아이콘(`#profile_image_options`)** 기능을 Minecraft Bedrock에서 바로 테스트할 수 있는 샘플 애드온입니다.

## 포함된 테스트 탭

1. **멀티 3D 플레이어 (`player`)**
   - 한 화면에 `live_player_renderer` 2개를 동시에 렌더링 (`look_at_cursor` 시선 추적 + `auto` 자동 회전).
2. **몹 / 커스텀 Geo 전환 (`mobs`)**
   - `player.entity.json` + `render_controllers/mp_demo_ui_models.render_controllers.json` 페이퍼돌 하이재킹으로 월드 속 플레이어 외형은 건드리지 않고 UI 페이퍼돌만 실시간 전환:
     - `0`: 플레이어 기본
     - `1`: 크리퍼 (`geometry.creeper`)
     - `2`: 좀비 (`geometry.zombie.v1.8`)
     - `3`: 철 골렘 (`geometry.irongolem`)
     - `4`: 크리스탈 드론 (`assets/crystal_drone.geo.json` + `assets/crystal_drone.png` 커스텀 Geo)
3. **프로필 아이콘 (`profile`)**
   - 동적 바인딩 `live_icon` (`§p§00` 슬롯 + `#profile_image_options`)으로 `type 1, 3, 4, 5, 6, 7` 실시간 전환 및 하단 `rawJSON` 표시.
   - 고정 URL `url_preview` (`type: 7`, `https://mc-heads.net/avatar/Steve/128`) 동시 표시.

## 빌드 방법

```powershell
node examples/model-profile-demo/build_mcpack.mjs
```

생성된 `examples/model-profile-demo/dist/mp_demo.mcaddon`을 더블클릭하여 Minecraft Bedrock에 임포트하세요.

## 인게임 테스트 방법

1. 월드 생성 시 **베타 API(Beta APIs)** 실험 옵션을 켜고 `3D 모델 & 프로필 아이콘 데모` BP/RP를 적용합니다.
2. 스폰 시 지급되는 **나침반을 우클릭**하거나 채팅에 `!demo` (`!mobs`, `!profile`)를 입력합니다.
3. 본인 또는 친구의 XUID로 `type 1, 3, 4, 5`를 확인하려면 채팅에 아래처럼 입력한 뒤 프로필 탭을 엽니다:
   ```
   !xuid 2535416586892904
   ```
   (또는 `/scriptevent mp_demo:xuid <XUID>`, `/scriptevent mp_demo:open mobs`)
