import type { FurnitureModelKey } from '../types/scene.ts';

interface FurnitureThumbProps {
  modelKey: FurnitureModelKey;
  className?: string;
}

/**
 * Curated architectural line-art silhouettes for the Asset Library & Style Variant Switcher.
 * Rendered as crisp inline SVGs so users can visually pick furniture shapes and styles.
 */
export function FurnitureThumb({ modelKey, className = 'w-16 h-11' }: FurnitureThumbProps) {
  const stroke = '#C9A36A';
  const muted = 'rgba(238,240,244,0.34)';
  const fillSoft = 'rgba(201,163,106,0.12)';
  const fillMid = 'rgba(238,240,244,0.08)';

  return (
    <svg
      viewBox="0 0 80 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {modelKey === 'sofa_sectional' && (
        <>
          <rect x="8" y="21" width="44" height="17" rx="2" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <rect x="52" y="12" width="20" height="32" rx="2" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <path d="M10 21V15C10 13.8 11 13 12 13H50C51 13 52 13.8 52 15V21" stroke={muted} strokeWidth="1.2" />
          <line x1="25" y1="21" x2="25" y2="38" stroke={muted} strokeWidth="1" />
          <line x1="40" y1="21" x2="40" y2="38" stroke={muted} strokeWidth="1" />
          <rect x="10" y="38" width="42" height="3" fill={muted} />
          <rect x="54" y="44" width="16" height="3" fill={muted} />
        </>
      )}

      {modelKey === 'sofa_modern_3seat' && (
        <>
          <rect x="10" y="18" width="60" height="12" rx="2" fill={fillMid} stroke={muted} strokeWidth="1.2" />
          <rect x="8" y="26" width="64" height="12" rx="1.5" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <rect x="6" y="22" width="6" height="16" rx="1" fill={fillSoft} stroke={stroke} strokeWidth="1.2" />
          <rect x="68" y="22" width="6" height="16" rx="1" fill={fillSoft} stroke={stroke} strokeWidth="1.2" />
          <line x1="30" y1="26" x2="30" y2="38" stroke={muted} strokeWidth="1" />
          <line x1="50" y1="26" x2="50" y2="38" stroke={muted} strokeWidth="1" />
          <line x1="12" y1="38" x2="12" y2="44" stroke={stroke} strokeWidth="1.4" />
          <line x1="68" y1="38" x2="68" y2="44" stroke={stroke} strokeWidth="1.4" />
        </>
      )}

      {modelKey === 'bed_platform_queen' && (
        <>
          <rect x="16" y="10" width="48" height="14" rx="2" fill={fillMid} stroke={muted} strokeWidth="1.2" />
          <rect x="21" y="16" width="16" height="8" rx="1.5" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
          <rect x="43" y="16" width="16" height="8" rx="1.5" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
          <rect x="14" y="24" width="52" height="18" rx="1.5" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <line x1="14" y1="32" x2="66" y2="32" stroke={muted} strokeWidth="1" />
          <rect x="11" y="42" width="58" height="3.5" rx="0.5" fill={muted} />
        </>
      )}

      {modelKey === 'chair_lounge' && (
        <>
          <path d="M24 14C24 11 56 11 56 14L52 29H28L24 14Z" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <rect x="22" y="29" width="36" height="8" rx="2" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <line x1="27" y1="37" x2="23" y2="47" stroke={muted} strokeWidth="1.5" />
          <line x1="53" y1="37" x2="57" y2="47" stroke={muted} strokeWidth="1.5" />
          <line x1="28" y1="42" x2="52" y2="42" stroke={muted} strokeWidth="1" />
        </>
      )}

      {modelKey === 'chair_dining' && (
        <>
          <path d="M27 14C27 9 53 9 53 14" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" />
          <line x1="28" y1="14" x2="29" y2="31" stroke={muted} strokeWidth="1.2" />
          <line x1="52" y1="14" x2="51" y2="31" stroke={muted} strokeWidth="1.2" />
          <path d="M40 11L35 28M40 11L45 28" stroke={muted} strokeWidth="1.1" />
          <rect x="24" y="30" width="32" height="5" rx="1" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
          <line x1="27" y1="35" x2="25" y2="48" stroke={stroke} strokeWidth="1.3" />
          <line x1="53" y1="35" x2="55" y2="48" stroke={stroke} strokeWidth="1.3" />
        </>
      )}

      {modelKey === 'table_dining_oak' && (
        <>
          <rect x="8" y="20" width="64" height="4.5" rx="1" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <path d="M20 24.5L15 46M20 24.5L26 46" stroke={muted} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M60 24.5L54 46M60 24.5L65 46" stroke={muted} strokeWidth="1.8" strokeLinecap="round" />
          <line x1="24" y1="37" x2="56" y2="37" stroke={muted} strokeWidth="1.1" />
        </>
      )}

      {modelKey === 'table_coffee_travertine' && (
        <>
          <rect x="12" y="25" width="56" height="6" rx="2.5" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <rect x="19" y="31" width="11" height="13" rx="1" fill={fillMid} stroke={muted} strokeWidth="1.2" />
          <rect x="50" y="31" width="11" height="13" rx="1" fill={fillMid} stroke={muted} strokeWidth="1.2" />
        </>
      )}

      {modelKey === 'table_side_round' && (
        <>
          <ellipse cx="40" cy="18" rx="16" ry="5" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <path d="M24 18V40C24 43 31 45 40 45C49 45 56 43 56 40V18" fill={fillMid} stroke={muted} strokeWidth="1.2" />
          <line x1="24" y1="29" x2="56" y2="29" stroke={stroke} strokeWidth="1.2" strokeDasharray="3 2" />
        </>
      )}

      {modelKey === 'wardrobe_fluted' && (
        <>
          <rect x="19" y="6" width="42" height="42" rx="1" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <line x1="40" y1="6" x2="40" y2="48" stroke={stroke} strokeWidth="1.2" />
          {[24, 29, 34, 46, 51, 56].map((x) => (
            <line key={x} x1={x} y1="8" x2={x} y2="44" stroke={muted} strokeWidth="0.9" />
          ))}
          <line x1="37" y1="22" x2="37" y2="31" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
          <line x1="43" y1="22" x2="43" y2="31" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
          <rect x="20" y="44" width="40" height="4" fill={muted} />
        </>
      )}

      {modelKey === 'kitchen_cabinet_run' && (
        <>
          <rect x="8" y="23" width="64" height="4" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <rect x="10" y="27" width="60" height="19" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
          <line x1="30" y1="27" x2="30" y2="46" stroke={muted} strokeWidth="1" />
          <line x1="50" y1="27" x2="50" y2="46" stroke={muted} strokeWidth="1" />
          <path d="M40 23V14C40 11 45 11 45 15V17" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" />
          <line x1="16" y1="32" x2="24" y2="32" stroke={stroke} strokeWidth="1.4" />
          <line x1="56" y1="32" x2="64" y2="32" stroke={stroke} strokeWidth="1.4" />
        </>
      )}

      {modelKey === 'storage_credenza' && (
        <>
          <rect x="10" y="22" width="60" height="16" rx="1" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <line x1="10" y1="26" x2="70" y2="26" stroke={muted} strokeWidth="1" />
          <line x1="30" y1="26" x2="30" y2="38" stroke={muted} strokeWidth="1" />
          <line x1="50" y1="26" x2="50" y2="38" stroke={muted} strokeWidth="1" />
          <line x1="15" y1="38" x2="14" y2="46" stroke={muted} strokeWidth="1.5" />
          <line x1="65" y1="38" x2="66" y2="46" stroke={muted} strokeWidth="1.5" />
        </>
      )}

      {modelKey === 'storage_bookshelf' && (
        <>
          <rect x="20" y="6" width="40" height="44" fill={fillMid} stroke={stroke} strokeWidth="1.4" />
          {[15, 24, 33, 42].map((y) => (
            <line key={y} x1="20" y1={y} x2="60" y2={y} stroke={stroke} strokeWidth="1.2" />
          ))}
          <rect x="24" y="9" width="5" height="6" fill={fillSoft} stroke={muted} strokeWidth="0.8" />
          <rect x="30" y="10" width="4" height="5" fill={fillSoft} stroke={muted} strokeWidth="0.8" />
          <rect x="44" y="27" width="8" height="6" fill={fillSoft} stroke={muted} strokeWidth="0.8" />
          <circle cx="31" cy="39" r="3" fill={fillSoft} stroke={muted} strokeWidth="0.8" />
        </>
      )}

      {modelKey === 'light_pendant_brass' && (
        <>
          <rect x="28" y="6" width="24" height="3" fill={muted} />
          <line x1="34" y1="9" x2="34" y2="27" stroke={muted} strokeWidth="1" />
          <line x1="46" y1="9" x2="46" y2="27" stroke={muted} strokeWidth="1" />
          <line x1="14" y1="27" x2="66" y2="27" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          {[22, 34, 46, 58].map((cx) => (
            <circle key={cx} cx={cx} cy="33" r="4.5" fill={fillSoft} stroke={stroke} strokeWidth="1.2" />
          ))}
        </>
      )}

      {modelKey === 'light_floor_arc' && (
        <>
          <ellipse cx="26" cy="46" rx="9" ry="3" fill={fillMid} stroke={muted} strokeWidth="1.3" />
          <path d="M26 44V20C26 10 50 9 54 19" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M46 21H62L60 30H48L46 21Z" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
        </>
      )}

      {modelKey === 'curtain_drapery' && (
        <>
          <line x1="10" y1="10" x2="70" y2="10" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
          <path d="M14 10H31V47C26 45 21 48 14 47V10Z" fill={fillSoft} stroke={muted} strokeWidth="1.2" />
          <path d="M49 10H66V47C60 48 55 45 49 47V10Z" fill={fillSoft} stroke={muted} strokeWidth="1.2" />
          {[20, 25, 55, 60].map((x) => (
            <line key={x} x1={x} y1="10" x2={x} y2="46" stroke={stroke} strokeWidth="0.9" strokeOpacity="0.6" />
          ))}
        </>
      )}

      {modelKey === 'mirror_arched_brass' && (
        <>
          <path d="M26 49V22C26 13 54 13 54 22V49H26Z" fill={fillMid} stroke={stroke} strokeWidth="1.6" />
          <path d="M31 44L47 22" stroke="rgba(255,255,255,0.28)" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M38 45L50 29" stroke="rgba(255,255,255,0.18)" strokeWidth="1" strokeLinecap="round" />
        </>
      )}

      {modelKey === 'plant_fiddle_leaf' && (
        <>
          <path d="M32 36H48L46 48H34L32 36Z" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <path d="M40 36V19" stroke={muted} strokeWidth="1.6" />
          <ellipse cx="32" cy="24" rx="8" ry="5" transform="rotate(-28 32 24)" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
          <ellipse cx="48" cy="22" rx="8" ry="5" transform="rotate(28 48 22)" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
          <ellipse cx="40" cy="14" rx="6" ry="7" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
        </>
      )}

      {modelKey === 'decor_vase_trio' && (
        <>
          <path d="M22 44C18 36 20 26 24 22H28C32 26 34 36 30 44H22Z" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
          <path d="M38 44C35 34 37 18 41 14H45C49 18 51 34 48 44H38Z" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <path d="M54 44C52 38 53 31 57 29H61C65 31 66 38 64 44H54Z" fill={fillSoft} stroke={muted} strokeWidth="1.2" />
        </>
      )}

      {modelKey === 'decor_wall_art' && (
        <>
          <rect x="14" y="10" width="52" height="36" fill={fillMid} stroke={stroke} strokeWidth="1.5" />
          <rect x="19" y="15" width="42" height="26" fill={fillSoft} stroke={muted} strokeWidth="1" />
          <circle cx="34" cy="27" r="7" stroke={stroke} strokeWidth="1.1" />
          <path d="M38 38L49 23L57 38" stroke={muted} strokeWidth="1.1" />
        </>
      )}

      {modelKey === 'decor_area_rug' && (
        <>
          <polygon points="18,16 66,16 62,42 14,42" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
          <polygon points="23,20 60,20 57,38 20,38" stroke={muted} strokeWidth="1" strokeDasharray="3 2" />
        </>
      )}

      {modelKey === 'arch_floating_stairs' && (
        <>
          {[0, 1, 2, 3, 4].map((i) => (
            <rect
              key={i}
              x={14 + i * 10}
              y={42 - i * 8}
              width="20"
              height="4"
              fill={fillSoft}
              stroke={stroke}
              strokeWidth="1.2"
            />
          ))}
          <line x1="16" y1="36" x2="64" y2="6" stroke={muted} strokeWidth="1.1" strokeDasharray="3 2" />
        </>
      )}

      {modelKey === 'arch_skylight_frame' && (
        <>
          <polygon points="16,18 68,18 60,40 8,40" fill={fillMid} stroke={stroke} strokeWidth="1.5" />
          <line x1="33" y1="18" x2="25" y2="40" stroke={stroke} strokeWidth="1.1" />
          <line x1="50" y1="18" x2="42" y2="40" stroke={stroke} strokeWidth="1.1" />
          <line x1="12" y1="29" x2="64" y2="29" stroke={muted} strokeWidth="1" />
        </>
      )}

      {modelKey === 'sofa_curved_boucle' && (
        <>
          <path d="M12 33C18 16 62 16 68 33C64 41 16 41 12 33Z" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <path d="M16 29C22 14 58 14 64 29" stroke={muted} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M22 41C32 45 48 45 58 41" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" />
        </>
      )}

      {modelKey === 'bed_canopy_modern' && (
        <>
          <rect x="18" y="8" width="44" height="38" stroke={muted} strokeWidth="1.3" />
          <line x1="18" y1="8" x2="18" y2="48" stroke={stroke} strokeWidth="1.4" />
          <line x1="62" y1="8" x2="62" y2="48" stroke={stroke} strokeWidth="1.4" />
          <rect x="20" y="28" width="40" height="14" rx="1.5" fill={fillSoft} stroke={stroke} strokeWidth="1.2" />
          <rect x="24" y="23" width="14" height="6" rx="1" fill={fillMid} stroke={stroke} strokeWidth="1" />
          <rect x="42" y="23" width="14" height="6" rx="1" fill={fillMid} stroke={stroke} strokeWidth="1" />
        </>
      )}

      {modelKey === 'chair_armchair_velvet' && (
        <>
          <path d="M22 28C22 14 58 14 58 28V35H22V28Z" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <ellipse cx="40" cy="31" rx="15" ry="6" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
          <line x1="40" y1="37" x2="40" y2="44" stroke={stroke} strokeWidth="1.8" />
          <ellipse cx="40" cy="45" rx="11" ry="2.5" stroke={stroke} strokeWidth="1.3" />
        </>
      )}

      {modelKey === 'table_dining_round_marble' && (
        <>
          <ellipse cx="40" cy="18" rx="26" ry="7" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <path d="M31 24L35 45H45L49 24" fill={fillMid} stroke={muted} strokeWidth="1.3" />
          <ellipse cx="40" cy="45" rx="13" ry="3" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
        </>
      )}

      {modelKey === 'wardrobe_glass_boutique' && (
        <>
          <rect x="18" y="6" width="44" height="42" fill={fillMid} stroke={stroke} strokeWidth="1.4" />
          <line x1="40" y1="6" x2="40" y2="48" stroke={stroke} strokeWidth="1.2" />
          <line x1="20" y1="18" x2="38" y2="18" stroke={muted} strokeWidth="1" />
          <line x1="20" y1="29" x2="38" y2="29" stroke={muted} strokeWidth="1" />
          <line x1="42" y1="15" x2="60" y2="15" stroke={stroke} strokeWidth="1.2" />
          <path d="M24 41L36 22" stroke="rgba(255,255,255,0.22)" strokeWidth="1.1" />
          <path d="M46 41L56 26" stroke="rgba(255,255,255,0.22)" strokeWidth="1.1" />
        </>
      )}

      {modelKey === 'kitchen_island_bar' && (
        <>
          <rect x="10" y="18" width="60" height="4.5" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <rect x="12" y="22.5" width="44" height="22" fill={fillSoft} stroke={muted} strokeWidth="1.2" />
          <line x1="12" y1="22.5" x2="12" y2="45" stroke={stroke} strokeWidth="1.5" />
          <line x1="68" y1="22.5" x2="68" y2="45" stroke={stroke} strokeWidth="1.5" />
          <rect x="44" y="30" width="11" height="4" rx="1" fill={fillSoft} stroke={stroke} strokeWidth="1" />
          <line x1="46" y1="34" x2="46" y2="45" stroke={muted} strokeWidth="1.1" />
          <line x1="53" y1="34" x2="53" y2="45" stroke={muted} strokeWidth="1.1" />
        </>
      )}

      {modelKey === 'light_chandelier_rings' && (
        <>
          <rect x="33" y="6" width="14" height="3" fill={muted} />
          <line x1="36" y1="9" x2="26" y2="27" stroke={muted} strokeWidth="0.9" />
          <line x1="44" y1="9" x2="54" y2="27" stroke={muted} strokeWidth="0.9" />
          <ellipse cx="40" cy="27" rx="22" ry="6" stroke={stroke} strokeWidth="1.6" />
          <ellipse cx="40" cy="37" rx="14" ry="4.5" stroke={stroke} strokeWidth="1.5" transform="rotate(-10 40 37)" />
        </>
      )}

      {modelKey === 'garden_olive_tree' && (
        <>
          <path d="M30 37H50L48 48H32L30 37Z" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
          <path d="M40 37C38 29 43 26 40 21" stroke={muted} strokeWidth="2.2" strokeLinecap="round" />
          <ellipse cx="32" cy="19" rx="11" ry="7" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
          <ellipse cx="48" cy="19" rx="11" ry="7" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
          <ellipse cx="40" cy="12" rx="12" ry="7" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
        </>
      )}

      {modelKey === 'garden_cypress_pair' && (
        <>
          <rect x="20" y="39" width="13" height="9" fill={fillMid} stroke={stroke} strokeWidth="1.1" />
          <rect x="47" y="39" width="13" height="9" fill={fillMid} stroke={stroke} strokeWidth="1.1" />
          <path d="M26.5 7C33 18 33 32 30 39H23C20 32 20 18 26.5 7Z" fill={fillSoft} stroke={stroke} strokeWidth="1.2" />
          <path d="M53.5 7C60 18 60 32 57 39H50C47 32 47 18 53.5 7Z" fill={fillSoft} stroke={stroke} strokeWidth="1.2" />
        </>
      )}

      {modelKey === 'garden_pergola_lounge' && (
        <>
          <line x1="14" y1="15" x2="14" y2="48" stroke={stroke} strokeWidth="1.8" />
          <line x1="66" y1="15" x2="66" y2="48" stroke={stroke} strokeWidth="1.8" />
          <rect x="10" y="11" width="60" height="4.5" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          {[18, 26, 34, 42, 50, 58].map((x) => (
            <line key={x} x1={x} y1="11" x2={x + 4} y2="15.5" stroke={stroke} strokeWidth="1.1" />
          ))}
        </>
      )}

      {modelKey === 'garden_outdoor_sofa' && (
        <>
          <rect x="11" y="25" width="58" height="14" rx="1.5" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
          <rect x="14" y="17" width="52" height="10" rx="1.5" fill={fillMid} stroke={muted} strokeWidth="1.2" />
          <line x1="14" y1="39" x2="14" y2="46" stroke={stroke} strokeWidth="1.6" />
          <line x1="66" y1="39" x2="66" y2="46" stroke={stroke} strokeWidth="1.6" />
          <line x1="30" y1="25" x2="30" y2="39" stroke={muted} strokeWidth="1" />
          <line x1="50" y1="25" x2="50" y2="39" stroke={muted} strokeWidth="1" />
        </>
      )}

      {modelKey === 'garden_sun_lounger' && (
        <>
          <path d="M12 22L28 32H68" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M16 19L30 28H65" stroke={muted} strokeWidth="3.5" strokeLinecap="round" />
          <line x1="20" y1="32" x2="20" y2="43" stroke={stroke} strokeWidth="1.5" />
          <line x1="62" y1="32" x2="62" y2="43" stroke={stroke} strokeWidth="1.5" />
        </>
      )}

      {modelKey === 'garden_planter_box' && (
        <>
          <rect x="12" y="29" width="56" height="17" rx="1" fill={fillMid} stroke={stroke} strokeWidth="1.4" />
          <ellipse cx="24" cy="24" rx="8" ry="6" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
          <ellipse cx="40" cy="22" rx="10" ry="8" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
          <ellipse cx="56" cy="24" rx="8" ry="6" fill={fillSoft} stroke={stroke} strokeWidth="1.1" />
        </>
      )}

      {modelKey === 'garden_bollard_lights' && (
        <>
          {[20, 40, 60].map((bx) => (
            <g key={bx}>
              <rect x={bx - 3.5} y="16" width="7" height="30" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
              <rect x={bx - 3.5} y="19" width="7" height="6" fill="rgba(255,214,132,0.55)" stroke={stroke} strokeWidth="0.9" />
              <line x1={bx - 6} y1="46" x2={bx + 6} y2="46" stroke={muted} strokeWidth="1.3" />
            </g>
          ))}
        </>
      )}

      {modelKey === 'bath_tub_freestanding' && (
        <>
          <path d="M12 28C12 40 20 44 40 44C60 44 68 40 68 28H12Z" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <ellipse cx="40" cy="28" rx="28" ry="5" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
          <path d="M68 44V16C68 12 63 12 62 17" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {modelKey === 'bath_vanity_double' && (
        <>
          <circle cx="28" cy="15" r="7.5" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
          <circle cx="52" cy="15" r="7.5" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
          <rect x="12" y="29" width="56" height="3.5" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
          <rect x="14" y="32.5" width="52" height="14" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
          <line x1="40" y1="32.5" x2="40" y2="46.5" stroke={muted} strokeWidth="1" />
        </>
      )}

      {modelKey === 'bath_shower_glass' && (
        <>
          <rect x="18" y="42" width="44" height="5" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
          <rect x="20" y="9" width="26" height="33" fill="rgba(160,210,220,0.14)" stroke={stroke} strokeWidth="1.3" />
          <line x1="56" y1="9" x2="56" y2="38" stroke={stroke} strokeWidth="1.4" />
          <path d="M56 11H44" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
          <line x1="41" y1="13" x2="47" y2="13" stroke={muted} strokeWidth="1.5" />
        </>
      )}

      {modelKey === 'bath_toilet_modern' && (
        <>
          <rect x="20" y="10" width="10" height="34" fill={fillMid} stroke={muted} strokeWidth="1.1" />
          <path d="M30 28H56C56 38 48 41 30 39V28Z" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <line x1="30" y1="26" x2="55" y2="26" stroke={stroke} strokeWidth="1.4" />
        </>
      )}

      {modelKey === 'bath_towel_rail' && (
        <>
          <line x1="26" y1="8" x2="26" y2="48" stroke={stroke} strokeWidth="1.5" />
          <line x1="54" y1="8" x2="54" y2="48" stroke={stroke} strokeWidth="1.5" />
          {[14, 22, 30, 38, 46].map((y) => (
            <line key={y} x1="26" y1={y} x2="54" y2={y} stroke={stroke} strokeWidth="1.1" />
          ))}
          <rect x="31" y="21" width="18" height="15" rx="1.5" fill={fillSoft} stroke={muted} strokeWidth="1.1" />
        </>
      )}

      {modelKey === 'dressing_closet_lshape' && (
        <>
          <rect x="10" y="9" width="60" height="38" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <line x1="30" y1="9" x2="30" y2="47" stroke={stroke} strokeWidth="1.1" />
          <line x1="50" y1="9" x2="50" y2="47" stroke={stroke} strokeWidth="1.1" />
          <line x1="12" y1="18" x2="28" y2="18" stroke={stroke} strokeWidth="1.2" />
          <line x1="52" y1="18" x2="68" y2="18" stroke={stroke} strokeWidth="1.2" />
          <line x1="32" y1="22" x2="48" y2="22" stroke={muted} strokeWidth="1" />
          <line x1="32" y1="31" x2="48" y2="31" stroke={muted} strokeWidth="1" />
        </>
      )}

      {modelKey === 'dressing_island_glass' && (
        <>
          <rect x="14" y="18" width="52" height="5" fill="rgba(210,235,240,0.18)" stroke={stroke} strokeWidth="1.3" />
          <rect x="16" y="23" width="48" height="20" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
          <line x1="40" y1="23" x2="40" y2="43" stroke={muted} strokeWidth="1" />
          <line x1="25" y1="31" x2="33" y2="31" stroke={stroke} strokeWidth="1.4" />
          <line x1="47" y1="31" x2="55" y2="31" stroke={stroke} strokeWidth="1.4" />
        </>
      )}

      {modelKey === 'dressing_vanity_desk' && (
        <>
          <ellipse cx="40" cy="17" rx="9" ry="11" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <rect x="16" y="30" width="48" height="4.5" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
          <line x1="20" y1="34.5" x2="20" y2="47" stroke={muted} strokeWidth="1.3" />
          <line x1="60" y1="34.5" x2="60" y2="47" stroke={muted} strokeWidth="1.3" />
          <rect x="33" y="37" width="14" height="10" rx="2" fill={fillSoft} stroke={stroke} strokeWidth="1" />
        </>
      )}

      {modelKey === 'arch_balcony_glass' && (
        <>
          <rect x="8" y="36" width="64" height="6" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <rect x="10" y="16" width="60" height="20" fill="rgba(190,225,235,0.16)" stroke={stroke} strokeWidth="1.2" />
          <line x1="30" y1="16" x2="30" y2="36" stroke={stroke} strokeWidth="1" />
          <line x1="50" y1="16" x2="50" y2="36" stroke={stroke} strokeWidth="1" />
        </>
      )}

      {modelKey === 'ac_split_unit' && (
        <>
          <rect x="10" y="19" width="60" height="17" rx="3" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <line x1="15" y1="31" x2="65" y2="31" stroke={muted} strokeWidth="1.4" />
          <rect x="55" y="23" width="8" height="3" rx="0.5" fill="#7FD8ED" />
        </>
      )}

      {modelKey === 'ac_tower_modern' && (
        <>
          <rect x="29" y="8" width="22" height="38" rx="3" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <rect x="33" y="13" width="14" height="14" fill={fillMid} stroke={muted} strokeWidth="1" />
          <line x1="34" y1="33" x2="46" y2="33" stroke={stroke} strokeWidth="1.4" />
        </>
      )}
      {modelKey === 'office_desk_executive' && (
        <>
          <rect x="10" y="20" width="60" height="4" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <rect x="50" y="24" width="16" height="20" fill={fillSoft} stroke={stroke} strokeWidth="1.2" />
          <line x1="14" y1="24" x2="14" y2="44" stroke={stroke} strokeWidth="2" />
          <rect x="30" y="13" width="14" height="7" fill={fillSoft} stroke={muted} strokeWidth="1.1" />
        </>
      )}
      {modelKey === 'office_chair_ergonomic' && (
        <>
          <rect x="29" y="9" width="22" height="19" rx="4" fill={fillSoft} stroke={stroke} strokeWidth="1.3" />
          <rect x="25" y="29" width="30" height="5" rx="2" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
          <line x1="40" y1="34" x2="40" y2="42" stroke={stroke} strokeWidth="1.6" />
          <line x1="27" y1="43" x2="53" y2="43" stroke={stroke} strokeWidth="1.5" />
        </>
      )}
      {modelKey === 'kitchen_fridge_french' && (
        <>
          <rect x="23" y="7" width="34" height="39" rx="2" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <line x1="40" y1="7" x2="40" y2="32" stroke={stroke} strokeWidth="1.2" />
          <line x1="23" y1="32" x2="57" y2="32" stroke={stroke} strokeWidth="1.3" />
          <rect x="27" y="15" width="7" height="9" fill={fillMid} />
        </>
      )}
      {modelKey === 'light_wall_sconce' && (
        <>
          <rect x="35" y="10" width="10" height="32" rx="1" fill={fillMid} stroke={stroke} strokeWidth="1.2" />
          <rect x="33" y="13" width="14" height="26" rx="4" fill="rgba(255,220,150,0.3)" stroke={stroke} strokeWidth="1.2" />
        </>
      )}
      {modelKey === 'storage_entry_console' && (
        <>
          <rect x="12" y="18" width="56" height="4" fill={fillMid} stroke={stroke} strokeWidth="1.3" />
          <rect x="20" y="22" width="7" height="22" fill={fillSoft} stroke={stroke} strokeWidth="1.2" />
          <rect x="53" y="22" width="7" height="22" fill={fillSoft} stroke={stroke} strokeWidth="1.2" />
          <path d="M35 18 Q40 12 45 18" fill="none" stroke={stroke} strokeWidth="1.3" />
        </>
      )}
      {modelKey === 'decor_fireplace_modern' && (
        <>
          <rect x="8" y="22" width="64" height="20" fill={fillSoft} stroke={stroke} strokeWidth="1.4" />
          <rect x="18" y="27" width="44" height="9" fill="#181B22" stroke={muted} strokeWidth="1" />
          <line x1="22" y1="34" x2="58" y2="34" stroke="#FF9B42" strokeWidth="2.4" />
        </>
      )}
    </svg>
  );
}
