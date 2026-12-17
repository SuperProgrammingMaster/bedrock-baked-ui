// 3D model renderers (live_player_renderer / live_horse_renderer / structure_editor_3d_renderer)
// and player.entity.json paperdoll hijacking.

import fs from 'node:fs';
import path from 'node:path';
import type {
  BakedCustomModelEntry,
  BakedModelPlacement,
  CustomModelDefinition,
  ModelLookMode,
  ModelRendererKind,
} from '../types.js';

/** Normalizes renderer kind (`player` | `horse` | `structure`). */
export function resolveModelRendererKind(raw: string | undefined): ModelRendererKind {
  const k = String(raw ?? 'player').trim().toLowerCase();
  if (k === 'horse' || k === 'live_horse_renderer') return 'horse';
  if (k === 'structure' || k === 'structure_editor_3d_renderer') return 'structure';
  return 'player';
}

/** Normalizes 3D paperdoll camera/look mode (`cursor` | `auto` | `fixed` | `gesture`). */
export function resolveModelLookMode(raw: string | undefined): ModelLookMode {
  const k = String(raw ?? 'cursor').trim().toLowerCase();
  if (k === 'auto' || k === 'spin') return 'auto';
  if (k === 'fixed' || k === 'static' || k === 'none') return 'fixed';
  if (k === 'gesture' || k === 'drag') return 'gesture';
  return 'cursor';
}

/** Builds a Bedrock JsonUI 3D model viewport control (`live_player_renderer`, `live_horse_renderer`, or `structure_editor_3d_renderer`). */
export function buildModelControl(
  placement: BakedModelPlacement,
  controlName: string,
): Record<string, unknown> {
  const scalePct = `${Math.round(Math.max(10, Math.min(200, placement.scale * 100)))}%`;
  const scalePctX = `${scalePct}x`;

  let rendererControl: Record<string, unknown>;

  if (placement.renderer === 'horse') {
    const bag: Record<string, unknown> = {
      '#look_at_cursor': placement.look === 'cursor',
    };
    if (placement.entityId) {
      bag['#entity_id'] = placement.entityId;
    }
    rendererControl = {
      type: 'custom',
      renderer: 'live_horse_renderer',
      layer: placement.layer,
      anchor_from: 'center',
      anchor_to: 'center',
      property_bag: bag,
    };
  } else if (placement.renderer === 'structure') {
    rendererControl = {
      type: 'custom',
      renderer: 'structure_editor_3d_renderer',
      layer: placement.layer,
      anchor_from: 'center',
      anchor_to: 'center',
      size: ['100%', '100%'],
    };
  } else {
    const bag: Record<string, unknown> = {};
    if (placement.look === 'cursor') {
      bag['#look_at_cursor'] = true;
    } else if (placement.look === 'auto') {
      bag['#look_at_cursor'] = false;
      bag['#rotation'] = 'auto';
      bag['#skin_rotation'] = true;
    } else if (placement.look === 'gesture') {
      bag['#look_at_cursor'] = false;
      bag['#rotation'] = 'gesture_x';
      bag['#gesture_delta_source'] = 'gesture_control';
      bag['#gesture_mouse_delta_x'] = '#gesture_mouse_delta_x';
    } else {
      bag['#look_at_cursor'] = false;
      bag['#rotation'] = 'custom_y';
      bag['#y_rotation_offset'] = placement.rotY ?? 0;
    }
    if (placement.rotY !== undefined && placement.look !== 'fixed') {
      bag['#y_rotation_offset'] = placement.rotY;
    }
    if (placement.rotX !== undefined) {
      bag['#x_rotation_offset'] = placement.rotX;
    }
    if (placement.skinIdx !== undefined) {
      bag['#skin_idx'] = placement.skinIdx;
    }
    rendererControl = {
      type: 'custom',
      renderer: 'live_player_renderer',
      layer: placement.layer,
      anchor_from: 'center',
      anchor_to: 'center',
      property_bag: bag,
    };
  }

  return {
    [controlName]: {
      type: 'panel',
      anchor_from: 'top_left',
      anchor_to: 'top_left',
      offset: [placement.xPct, placement.yPct],
      size: [placement.wPct, placement.hPct],
      clips_children: placement.clip,
      layer: placement.layer,
      controls: [
        {
          model_stage: {
            type: 'panel',
            anchor_from: 'center',
            anchor_to: 'center',
            size: placement.renderer === 'structure' ? ['100%', '100%'] : [scalePct, scalePctX],
            offset: [placement.offsetX, placement.offsetY],
            controls: [{ model_renderer: rendererControl }],
          },
        },
      ],
    },
  };
}

function writeJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n');
}

function buildVanillaPlayerBpEntity(modelPropertyId: string, modelCount: number): Record<string, unknown> {
  return {
    format_version: '1.21.0',
    'minecraft:entity': {
      description: {
        identifier: 'minecraft:player',
        spawn_category: 'creature',
        is_spawnable: false,
        is_summonable: false,
        properties: {
          [modelPropertyId]: {
            type: 'int',
            range: [0, Math.max(1, modelCount)],
            default: 0,
            client_sync: true,
          },
        },
      },
      component_groups: {
        'minecraft:add_raid_omen': {
          'minecraft:spell_effects': {
            add_effects: [
              {
                effect: 'raid_omen',
                duration: 30,
                display_on_screen_animation: true,
              },
            ],
          },
          'minecraft:timer': {
            time: [0.0, 0.0],
            looping: false,
            time_down_event: {
              event: 'minecraft:clear_add_raid_omen',
              target: 'self',
            },
          },
        },
        'minecraft:clear_add_raid_omen': {
          'minecraft:spell_effects': {},
        },
        'minecraft:raid_trigger': {
          'minecraft:raid_trigger': {
            triggered_event: {
              event: 'minecraft:remove_raid_trigger',
              target: 'self',
            },
          },
          'minecraft:spell_effects': {
            remove_effects: 'bad_omen',
          },
        },
      },
      components: {
        'minecraft:experience_reward': {
          on_death: 'Math.Min(query.player_level * 7, 100)',
        },
        'minecraft:type_family': {
          family: ['player'],
        },
        'minecraft:is_hidden_when_invisible': {},
        'minecraft:loot': {
          table: 'loot_tables/empty.json',
        },
        'minecraft:collision_box': {
          width: 0.6,
          height: 1.8,
        },
        'minecraft:can_climb': {},
        'minecraft:movement': {
          value: 0.1,
        },
        'minecraft:hurt_on_condition': {
          damage_conditions: [
            {
              filters: { test: 'in_lava', subject: 'self', operator: '==', value: true },
              cause: 'lava',
              damage_per_tick: 4,
            },
          ],
        },
        'minecraft:attack': {
          damage: 1,
        },
        'minecraft:exhaustion_values': {
          heal: 6,
          jump: 0.05,
          sprint_jump: 0.2,
          mine: 0.005,
          attack: 0.1,
          damage: 0.1,
          walk: 0.0,
          sprint: 0.1,
          swim: 0.01,
        },
        'minecraft:player.saturation': {
          value: 5,
          max: 20,
        },
        'minecraft:player.exhaustion': {
          value: 0,
          max: 20,
        },
        'minecraft:player.level': {
          value: 0,
          max: 24791,
        },
        'minecraft:player.experience': {
          value: 0,
          max: 1,
        },
        'minecraft:breathable': {
          total_supply: 15,
          suffocate_time: -1,
          inhale_time: 3.75,
          generates_bubbles: false,
        },
        'minecraft:nameable': {
          always_show: true,
          allow_name_tag_renaming: false,
        },
        'minecraft:physics': {
          push_towards_closest_space: true,
        },
        'minecraft:pushable': {
          is_pushable: false,
          is_pushable_by_piston: true,
        },
        'minecraft:insomnia': {
          days_until_insomnia: 3,
        },
        'minecraft:rideable': {
          seat_count: 2,
          family_types: ['parrot_tame'],
          pull_in_entities: true,
          seats: [
            { position: [0.4, -0.2, -0.1], min_rider_count: 0, max_rider_count: 0, lock_rider_rotation: 0 },
            { position: [-0.4, -0.2, -0.1], min_rider_count: 1, max_rider_count: 2, lock_rider_rotation: 0 },
          ],
        },
        'minecraft:conditional_bandwidth_optimization': {},
        'minecraft:block_climber': {},
        'minecraft:environment_sensor': {
          triggers: {
            filters: {
              all_of: [
                { test: 'has_mob_effect', subject: 'self', value: 'bad_omen' },
                { test: 'is_in_village', subject: 'self', value: true },
              ],
            },
            event: 'minecraft:gain_raid_omen',
          },
        },
      },
      events: {
        'minecraft:gain_raid_omen': {
          add: { component_groups: ['minecraft:add_raid_omen'] },
        },
        'minecraft:clear_add_raid_omen': {
          remove: { component_groups: ['minecraft:add_raid_omen'] },
          add: { component_groups: ['minecraft:clear_add_raid_omen'] },
        },
        'minecraft:trigger_raid': {
          add: { component_groups: ['minecraft:raid_trigger'] },
        },
        'minecraft:remove_raid_trigger': {
          remove: { component_groups: ['minecraft:raid_trigger'] },
        },
      },
    },
  };
}

/**
 * Generates Resource Pack & Behavior Pack files to hijack `live_player_renderer` (paperdoll-only)
 * for custom 3D geometries and vanilla/custom mobs while leaving in-world player rendering untouched.
 */
export function writePlayerModelHijackFiles(opts: {
  namespace: string;
  rpDir: string;
  bpDir: string;
  models: readonly CustomModelDefinition[];
  modelPropertyId: string;
}): BakedCustomModelEntry[] {
  const { namespace: ns, rpDir, bpDir, models, modelPropertyId } = opts;
  if (models.length === 0) return [];

  const entries: BakedCustomModelEntry[] = [];
  const rpGeos: Record<string, string> = {
    default: 'geometry.humanoid.custom',
    cape: 'geometry.cape',
  };
  const rpTextures: Record<string, string> = {
    default: 'textures/entity/steve',
    cape: 'textures/entity/cape_invisible',
  };
  const rpMaterials: Record<string, string> = {
    default: 'entity_alphatest',
    cape: 'entity_alphatest',
    animated: 'player_animated',
    spectator: 'player_spectator',
  };

  const rcGeoArray: string[] = [];
  const rcTexArray: string[] = [];
  const rcMatArray: string[] = [];

  for (let i = 0; i < models.length; i++) {
    const m = models[i];
    const mat = m.material || 'entity_alphatest';
    const scale = m.scale ?? 1.0;
    const key = `bui_m${i}`;

    rpGeos[key] = m.geometry;
    rpTextures[key] = m.texture;
    rpMaterials[key] = mat;

    rcGeoArray.push(`Geometry.${key}`);
    rcTexArray.push(`Texture.${key}`);
    rcMatArray.push(`Material.${key}`);

    if (m.geometryFile && fs.existsSync(m.geometryFile)) {
      const destGeo = path.join(rpDir, 'models', 'entity', path.basename(m.geometryFile));
      fs.mkdirSync(path.dirname(destGeo), { recursive: true });
      fs.copyFileSync(m.geometryFile, destGeo);
    }
    if (m.textureFile && fs.existsSync(m.textureFile)) {
      const texRel = m.texture.endsWith('.png') ? m.texture : `${m.texture}.png`;
      const destTex = path.join(rpDir, texRel);
      fs.mkdirSync(path.dirname(destTex), { recursive: true });
      fs.copyFileSync(m.textureFile, destTex);
    }

    entries.push({
      id: m.id,
      index: i + 1,
      geometry: m.geometry,
      texture: m.texture,
      material: mat,
      scale,
    });
  }

  const rcName = `controller.render.${ns}_ui_models`;
  const idxExpr = `math.clamp(query.property('${modelPropertyId}') - 1, 0, ${Math.max(0, models.length - 1)})`;

  writeJson(path.join(rpDir, 'render_controllers', `${ns}_ui_models.render_controllers.json`), {
    format_version: '1.8.0',
    render_controllers: {
      [rcName]: {
        arrays: {
          geometries: { 'Array.bui_geos': rcGeoArray },
          textures: { 'Array.bui_skins': rcTexArray },
          materials: { 'Array.bui_mats': rcMatArray },
        },
        geometry: `Array.bui_geos[${idxExpr}]`,
        materials: [{ '*': `Array.bui_mats[${idxExpr}]` }],
        textures: [`Array.bui_skins[${idxExpr}]`],
      },
    },
  });

  const propZeroGuard = `query.property('${modelPropertyId}') == 0`;
  const propActiveGuard = `!variable.is_first_person && !variable.map_face_icon && query.property('${modelPropertyId}') > 0`;

  writeJson(path.join(rpDir, 'entity', 'player.entity.json'), {
    format_version: '1.26.0',
    'minecraft:client_entity': {
      description: {
        identifier: 'minecraft:player',
        materials: rpMaterials,
        textures: rpTextures,
        geometry: rpGeos,
        scripts: {
          scale: '0.9375',
          initialize: [
            'v.is_holding_right = 0.0;',
            'v.is_blinking = 0.0;',
            'v.last_blink_time = 0.0;',
            'v.hand_bob = 0.0;',
            'v.melee_spear_java_to_bedrock_scale = 40.0;',
          ],
          pre_animation: [
            'v.helmet_layer_visible = !query.has_head_gear;',
            'v.leg_layer_visible = 1.0;',
            'v.boot_layer_visible = 1.0;',
            'v.chest_layer_visible = 1.0;',
            'v.attack_body_rot_y = Math.sin(360 * Math.sqrt(v.attack_time)) * 10.0;',
            'v.tcos0 = math.cos(query.modified_distance_moved * 38.17) * query.modified_move_speed / v.gliding_speed_value * 57.3;',
            'v.first_person_item_rotation_factor = math.sin((1 - v.attack_time) * 180.0);',
            'v.hand_bob = query.life_time < 0.01 ? 0.0 : v.hand_bob + ((query.is_on_ground && query.is_alive ? math.clamp(math.sqrt(math.pow(query.position_delta(0), 2.0) + math.pow(query.position_delta(2), 2.0)), 0.0, 0.1) : 0.0) - v.hand_bob) * 0.02;',
            "v.mainhand_map_or_photo = q.get_equipped_item_name('main_hand') == 'filled_map' || q.get_equipped_item_name('main_hand') == 'photo_item';",
            "v.offhand_map_or_photo = q.get_equipped_item_name('off_hand') == 'filled_map' || q.get_equipped_item_name('off_hand') == 'photo_item';",
            "v.two_handed_map = v.mainhand_map_or_photo && q.get_equipped_item_name('off_hand') == '';",
            'v.map_angle = math.clamp(1 - v.player_x_rotation / 45.1, 0.0, 1.0);',
            'v.item_use_duration = query.main_hand_item_use_duration > 0.0 ? (query.main_hand_item_max_duration - (query.main_hand_item_use_duration - query.frame_alpha + 1.0)) : 0.0;',
            'v.item_use_normalized = query.main_hand_item_use_duration / query.main_hand_item_max_duration;',
            "v.riding_y_offset = query.is_riding_any_entity_of_type('minecraft:minecart', 'minecraft:boat', 'minecraft:chest_boat', 'minecraft:strider') ? -3.0 : 0.0;",
            "v.melee_spear_equipped = query.equipped_item_any_tag('slot.weapon.mainhand', 'minecraft:is_spear');",
            'v.tp_melee_spear_base_arm_rotation_x = (query.is_swimming || query.is_gliding) ? (-115.0 - query.target_x_rotation) : (query.is_crawling ? -115.0 : -30.0);',
          ],
          animate: ['root'],
          variables: {
            'variable.fp_melee_spear_use_attachable_rotation_z': 'public',
            'variable.tp_melee_spear_use_attachable_rotation_z': 'public',
            'variable.fp_melee_spear_attack_attachable_rotation_z': 'public',
            'variable.tp_melee_spear_attack_attachable_position_z': 'public',
            'variable.attack_time': 'public',
            'variable.item_use_normalized': 'public',
          },
          should_update_effects_offscreen: '1.0',
        },
        animations: {
          root: 'controller.animation.player.root',
          base_controller: 'controller.animation.player.base',
          hudplayer: 'controller.animation.player.hudplayer',
          humanoid_base_pose: 'animation.humanoid.base_pose',
          look_at_target: 'controller.animation.humanoid.look_at_target',
          look_at_target_ui: 'animation.player.look_at_target.ui',
          look_at_target_default: 'animation.humanoid.look_at_target.default',
          look_at_target_gliding: 'animation.humanoid.look_at_target.gliding',
          look_at_target_swimming: 'animation.humanoid.look_at_target.swimming',
          look_at_target_inverted: 'animation.player.look_at_target.inverted',
          cape: 'animation.player.cape',
          'move.arms': 'animation.player.move.arms',
          'move.legs': 'animation.player.move.legs',
          swimming: 'animation.player.swim',
          'swimming.legs': 'animation.player.swim.legs',
          'riding.arms': 'animation.player.riding.arms',
          'riding.legs': 'animation.player.riding.legs',
          holding: 'animation.player.holding',
          brandish_spear: 'animation.humanoid.brandish_spear',
          charging: 'animation.humanoid.charging',
          'attack.positions': 'animation.player.attack.positions',
          'attack.rotations': 'animation.player.attack.rotations',
          sneaking: 'animation.player.sneaking',
          bob: 'animation.player.bob',
          damage_nearby_mobs: 'animation.humanoid.damage_nearby_mobs',
          bow_and_arrow: 'animation.humanoid.bow_and_arrow',
          use_item_progress: 'animation.humanoid.use_item_progress',
          skeleton_attack: 'animation.skeleton.attack',
          sleeping: 'animation.player.sleeping',
          first_person_base_pose: 'animation.player.first_person.base_pose',
          first_person_empty_hand: 'animation.player.first_person.empty_hand',
          first_person_swap_item: 'animation.player.first_person.swap_item',
          first_person_attack_controller: 'controller.animation.player.first_person_attack',
          first_person_attack_rotation: 'animation.player.first_person.attack_rotation',
          first_person_attack_rotation_item: 'animation.player.first_person.attack_rotation_item',
          first_person_vr_attack_rotation: 'animation.player.first_person.vr_attack_rotation',
          first_person_walk: 'animation.player.first_person.walk',
          first_person_map_controller: 'controller.animation.player.first_person_map',
          first_person_map_hold: 'animation.player.first_person.map_hold',
          first_person_map_hold_attack: 'animation.player.first_person.map_hold_attack',
          first_person_map_hold_off_hand: 'animation.player.first_person.map_hold_off_hand',
          first_person_map_hold_main_hand: 'animation.player.first_person.map_hold_main_hand',
          first_person_crossbow_equipped: 'animation.player.first_person.crossbow_equipped',
          first_person_crossbow_hold: 'animation.player.first_person.crossbow_hold',
          first_person_breathing_bob: 'animation.player.first_person.breathing_bob',
          third_person_crossbow_equipped: 'animation.player.crossbow_equipped',
          third_person_bow_equipped: 'animation.player.bow_equipped',
          crossbow_hold: 'animation.player.crossbow_hold',
          crossbow_controller: 'controller.animation.player.crossbow',
          shield_block_main_hand: 'animation.player.shield_block_main_hand',
          shield_block_off_hand: 'animation.player.shield_block_off_hand',
          blink: 'controller.animation.persona.blink',
          fishing_rod: 'animation.humanoid.fishing_rod',
          holding_spyglass: 'animation.humanoid.holding_spyglass',
          first_person_shield_block: 'animation.player.first_person.shield_block',
          tooting_goat_horn: 'animation.humanoid.tooting_goat_horn',
          holding_brush: 'animation.humanoid.holding_brush',
          brushing: 'animation.humanoid.brushing',
          crawling: 'animation.player.crawl',
          'crawling.legs': 'animation.player.crawl.legs',
          'swimming.no_right_arm': 'animation.player.swim.no_right_arm',
          'crawling.no_right_arm': 'animation.player.crawl.no_right_arm',
          'riding.root': 'animation.player.riding.root',
          holding_heavy_core: 'animation.player.holding_heavy_core',
          first_person_melee_spear_use: 'animation.player.first_person.melee_spear_use',
          first_person_melee_spear_hold: 'animation.player.first_person.melee_spear_hold',
          first_person_melee_spear_attack: 'animation.player.first_person.melee_spear_attack',
          first_person_melee_spear_controller: 'controller.animation.player.first_person_melee_spear',
          third_person_melee_spear_use: 'animation.humanoid.melee_spear_use',
          third_person_melee_spear_hold: 'animation.humanoid.melee_spear_hold',
          third_person_melee_spear_attack: 'animation.player.melee_spear_attack',
          third_person_melee_spear_controller: 'controller.animation.player.melee_spear',
        },
        render_controllers: [
          { 'controller.render.player.first_person_spectator': 'variable.is_first_person && query.is_spectator' },
          { 'controller.render.player.third_person_spectator': `!variable.is_first_person && !variable.map_face_icon && query.is_spectator && ${propZeroGuard}` },
          { 'controller.render.player.first_person': 'variable.is_first_person && !query.is_spectator' },
          { 'controller.render.player.third_person': `!variable.is_first_person && !variable.map_face_icon && !query.is_spectator && ${propZeroGuard}` },
          { 'controller.render.player.map': 'variable.map_face_icon' },
          { [rcName]: propActiveGuard },
        ],
        enable_attachables: true,
      },
    },
  });

  // Merge or create BP entities/player.json with client_sync integer property
  const bpPlayerPath = path.join(bpDir, 'entities', 'player.json');
  let bpPlayerJson: Record<string, unknown>;
  if (fs.existsSync(bpPlayerPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(bpPlayerPath, 'utf8')) as Record<string, unknown>;
      const ent = (parsed['minecraft:entity'] ?? {}) as Record<string, unknown>;
      const desc = (ent.description ?? {}) as Record<string, unknown>;
      const props = (desc.properties ?? {}) as Record<string, unknown>;
      props[modelPropertyId] = {
        type: 'int',
        range: [0, Math.max(1, models.length)],
        default: 0,
        client_sync: true,
      };
      desc.properties = props;
      ent.description = desc;
      parsed['minecraft:entity'] = ent;
      bpPlayerJson = parsed;
    } catch {
      bpPlayerJson = buildVanillaPlayerBpEntity(modelPropertyId, models.length);
    }
  } else {
    bpPlayerJson = buildVanillaPlayerBpEntity(modelPropertyId, models.length);
  }
  writeJson(bpPlayerPath, bpPlayerJson);

  return entries;
}
