interface FurnitureThumbnailProps {
  templateId: string;
  category: string;
  className?: string;
}

export function FurnitureThumbnail({
  templateId,
  category,
  className = 'w-full h-full',
}: FurnitureThumbnailProps) {
  const key = templateId.toLowerCase();

  // ── 0. Wall-Mounted Items (checked first so wall_* never hits floor fallbacks) ─
  if (key.includes('wall_tv')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <rect x="17" y="17.5" width="48" height="25" rx="2" fill="#09090b" opacity="0.65" />
        <rect x="15" y="15" width="50" height="26" rx="2" fill="#0c0e14" stroke="#52525b" strokeWidth="1.2" />
        <rect x="17" y="17" width="46" height="22" rx="1" fill="#111520" />
        <path d="M18 18 L39 18 L24 38 L18 38 Z" fill="#ffffff" opacity="0.06" />
        <path d="M44 18 L51 18 L36 38 L29 38 Z" fill="#ffffff" opacity="0.035" />
        <rect x="55" y="40" width="4" height="1" rx="0.5" fill="#d4af37" />
      </svg>
    );
  }

  if (key.includes('wall_art') || key.includes('canvas')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <rect x="21.5" y="13.5" width="39" height="31" rx="1.5" fill="#09090b" opacity="0.65" />
        <rect x="20" y="12" width="40" height="32" rx="1.5" fill="#5c3a21" stroke="#8b5a2b" strokeWidth="1.2" />
        <rect x="23" y="15" width="34" height="26" fill="#f3efe6" />
        <rect x="26" y="18" width="28" height="20" fill="#ebe3d5" stroke="#d6cec0" strokeWidth="0.6" />
        <path d="M29 36 L29 27 A6 6 0 0 1 41 27 L41 36 Z" fill="#b86448" />
        <circle cx="46" cy="23.5" r="3.4" fill="#d59b4c" />
        <path d="M40 33 A5 5 0 0 0 50 33 Z" fill="#252629" />
        <line x1="28" y1="36" x2="52" y2="36" stroke="#252629" strokeWidth="1" />
      </svg>
    );
  }

  if (key.includes('wall_mirror')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <circle cx="41.5" cy="29.5" r="16" fill="#09090b" opacity="0.6" />
        <circle cx="40" cy="28" r="16" fill="#d8e4ef" stroke="#d4af37" strokeWidth="2" />
        <circle cx="40" cy="28" r="14" fill="none" stroke="#ffffff" strokeWidth="0.6" opacity="0.5" />
        <line x1="31" y1="22" x2="41" y2="14" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" opacity="0.8" />
        <line x1="35" y1="36" x2="49" y2="23" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" opacity="0.6" />
      </svg>
    );
  }

  if (key.includes('wall_clock')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <circle cx="41.2" cy="29.2" r="15" fill="#09090b" opacity="0.55" />
        <circle cx="40" cy="28" r="15" fill="#f3efe6" stroke="#3f3f46" strokeWidth="2" />
        <line x1="40" y1="15.5" x2="40" y2="18.2" stroke="#27272a" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="40" y1="37.8" x2="40" y2="40.5" stroke="#27272a" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="27.5" y1="28" x2="30.2" y2="28" stroke="#27272a" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="49.8" y1="28" x2="52.5" y2="28" stroke="#27272a" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="40" y1="28" x2="33.5" y2="24" stroke="#18181b" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="40" y1="28" x2="48.5" y2="22.5" stroke="#18181b" strokeWidth="1.1" strokeLinecap="round" />
        <circle cx="40" cy="28" r="1.6" fill="#d4af37" />
      </svg>
    );
  }

  if (key.includes('wall_shelf')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <polygon points="15,34 65,34 62,37 18,37" fill="#09090b" opacity="0.7" />
        <polygon points="18,22 62,22 68,29 12,29" fill="#c49e6c" stroke="#e2c295" strokeWidth="0.9" />
        <line x1="22" y1="25" x2="56" y2="25" stroke="#9e7849" strokeWidth="0.7" opacity="0.6" />
        <line x1="19" y1="27" x2="61" y2="27" stroke="#9e7849" strokeWidth="0.6" opacity="0.5" />
        <rect x="12" y="29" width="56" height="5" rx="1" fill="#8b6238" stroke="#a67c4e" strokeWidth="0.8" />
      </svg>
    );
  }

  // ── 1. Lighting (checked BEFORE Tables so lamp_table_modern never matches 'table') ─
  if (key.includes('lamp_floor_arc') || (key.includes('lamp') && key.includes('arc'))) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <ellipse cx="56" cy="46" rx="8.5" ry="3.2" fill="#27272a" stroke="#71717a" strokeWidth="0.9" />
        <path d="M56 45 L56 27 C56 10 27 10 27 22" fill="none" stroke="#d4af37" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="27" cy="27" r="6" fill="#fde68a" opacity="0.22" />
        <path d="M20 26 C20 18.5 34 18.5 34 26 Z" fill="#fbf4e7" stroke="#d4af37" strokeWidth="1" />
        <circle cx="27" cy="26" r="2.2" fill="#fef08a" />
      </svg>
    );
  }

  if (key.includes('lamp_tripod') || key.includes('tripod')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <circle cx="40" cy="19" r="10" fill="#fde68a" opacity="0.16" />
        <line x1="40" y1="25" x2="27" y2="47.5" stroke="#a67c4e" strokeWidth="1.7" strokeLinecap="round" />
        <line x1="40" y1="25" x2="53" y2="47.5" stroke="#a67c4e" strokeWidth="1.7" strokeLinecap="round" />
        <line x1="40" y1="25" x2="40" y2="48.5" stroke="#8b5a2b" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="37.5" y="23.5" width="5" height="2.5" rx="0.8" fill="#d4af37" />
        <polygon points="31.5,12 48.5,12 50,24 30,24" fill="#fbf4e7" stroke="#d4af37" strokeWidth="1" />
      </svg>
    );
  }

  if (category === 'lighting' || key.includes('lamp')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <circle cx="40" cy="21" r="10" fill="#fde68a" opacity="0.2" />
        <path
          d="M35 46 C31.5 41 31.5 34 36.5 30 L43.5 30 C48.5 34 48.5 41 45 46 Z"
          fill="#d8cebe"
          stroke="#a89f91"
          strokeWidth="0.9"
        />
        <rect x="38.5" y="27" width="3" height="3.5" fill="#d4af37" />
        <polygon points="30.5,14 49.5,14 51,27 29,27" fill="#fbf4e7" stroke="#d4af37" strokeWidth="1" />
        <circle cx="40" cy="12.5" r="1.4" fill="#d4af37" />
      </svg>
    );
  }

  // ── 2. Decor & Botanical Plants (checked BEFORE Tables so plant_table_mini never matches 'table') ─
  if (key.includes('plant_table')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <path d="M40 31 Q31 20 22 25 Q29 28 38 32" fill="#214822" />
        <path d="M40 31 Q49 20 58 25 Q51 28 42 32" fill="#2e5f2c" />
        <path d="M40 31 Q32 14 27 16 Q33 23 39 31" fill="#3d7537" />
        <path d="M40 31 Q48 14 53 16 Q47 23 41 31" fill="#2e5f2c" />
        <path d="M40 31 Q38 14 40 12 Q43 19 41 31" fill="#4d8b44" />
        <ellipse cx="40" cy="31.5" rx="8.5" ry="2.2" fill="#231b15" />
        <path d="M31 32 C30.5 39 32 45 34.5 46.5 L45.5 46.5 C48 45 49.5 39 49 32 Z" fill="#d8cebe" stroke="#a89f91" strokeWidth="0.9" />
        <line x1="35" y1="33.5" x2="36" y2="45" stroke="#b8ae9e" strokeWidth="0.7" />
        <line x1="40" y1="33.5" x2="40" y2="45.5" stroke="#b8ae9e" strokeWidth="0.7" />
        <line x1="45" y1="33.5" x2="44" y2="45" stroke="#b8ae9e" strokeWidth="0.7" />
      </svg>
    );
  }

  if (key.includes('snake')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <path d="M35 35 Q31 22 33 12 Q37 22 37.5 35 Z" fill="#214822" stroke="#3d7537" strokeWidth="0.6" />
        <path d="M38.5 35 Q39 18 40.5 8 Q43 20 42 35 Z" fill="#3d7537" stroke="#5ea055" strokeWidth="0.6" />
        <path d="M42 35 Q45 21 47 13 Q47.5 24 44.5 35 Z" fill="#2e5f2c" stroke="#4d8b44" strokeWidth="0.6" />
        <path d="M32.5 35 Q29 26 28 20 Q33 27 35 35 Z" fill="#2e5f2c" />
        <path d="M45 35 Q49 26 51 21 Q48 29 45.5 35 Z" fill="#214822" />
        <rect x="32" y="34" width="16" height="13.5" rx="2" fill="#e4dfd5" stroke="#a8a29e" strokeWidth="0.9" />
        <line x1="36" y1="35.5" x2="36" y2="46.5" stroke="#c7bfb3" strokeWidth="0.7" />
        <line x1="40" y1="35.5" x2="40" y2="46.5" stroke="#c7bfb3" strokeWidth="0.7" />
        <line x1="44" y1="35.5" x2="44" y2="46.5" stroke="#c7bfb3" strokeWidth="0.7" />
      </svg>
    );
  }

  if (key.includes('monstera') || key.includes('plant')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <path d="M40 34 Q35 23 23 22 Q28 31 39 33" fill="#214822" stroke="#3d7537" strokeWidth="0.7" />
        <path d="M40 34 Q46 20 57 20 Q53 29 41 33" fill="#2e5f2c" stroke="#4d8b44" strokeWidth="0.7" />
        <path d="M40 34 Q33 15 31 11 Q39 17 40 33" fill="#3d7537" stroke="#5ea055" strokeWidth="0.7" />
        <path d="M40 34 Q46 14 48 11 Q44 21 41 33" fill="#2e5f2c" stroke="#4d8b44" strokeWidth="0.7" />
        <ellipse cx="40" cy="34" rx="8.5" ry="2.2" fill="#231b15" />
        <path d="M31 34 C30.5 40 32.5 45.5 34.5 47.5 L45.5 47.5 C47.5 45.5 49.5 40 49 34 Z" fill="#f0ece3" stroke="#b8b2a6" strokeWidth="0.9" />
      </svg>
    );
  }

  if (key.includes('rug') || key.includes('carpet')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <polygon points="40,14 68,28 40,42 12,28" fill="#d8cebe" stroke="#a89f91" strokeWidth="1" />
        <polygon points="40,18.5 60.5,28 40,37.5 19.5,28" fill="none" stroke="#f2ece1" strokeWidth="1.2" />
        <polygon points="40,21 56,28 40,35 24,28" fill="#cfc3b0" stroke="#9e9485" strokeWidth="0.6" strokeDasharray="2 2" />
      </svg>
    );
  }

  if (key.includes('mirror_arched') || key.includes('mirror')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="50" y1="31" x2="55" y2="46" stroke="#52525b" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M30 46.5 L30 22 C30 12.5 50 12.5 50 22 L50 46.5 Z" fill="#d8e4ef" stroke="#d4af37" strokeWidth="1.8" />
        <line x1="34" y1="25" x2="42" y2="17" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" opacity="0.85" />
        <line x1="35" y1="37" x2="46.5" y2="25.5" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" opacity="0.65" />
      </svg>
    );
  }

  // ── 3. Beds ────────────────────────────────────────────────────────────────
  if (key.includes('bed_modern_double')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="14" y1="43" x2="14" y2="48" stroke="#78543a" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="66" y1="43" x2="66" y2="48" stroke="#78543a" strokeWidth="1.8" strokeLinecap="round" />
        <rect x="17" y="11" width="46" height="14" rx="2.5" fill="#52525b" stroke="#a1a1aa" strokeWidth="0.9" />
        <line x1="28.5" y1="12" x2="28.5" y2="24" stroke="#3f3f46" strokeWidth="0.9" />
        <line x1="40" y1="12" x2="40" y2="24" stroke="#3f3f46" strokeWidth="0.9" />
        <line x1="51.5" y1="12" x2="51.5" y2="24" stroke="#3f3f46" strokeWidth="0.9" />
        <polygon points="17,24 63,24 68,44 12,44" fill="#3f3f46" stroke="#71717a" strokeWidth="0.9" />
        <polygon points="19,23 61,23 65,41 15,41" fill="#f2ece1" stroke="#d4d4d8" strokeWidth="0.7" />
        <rect x="22" y="20" width="15" height="7" rx="3" fill="#ffffff" stroke="#a1a1aa" strokeWidth="0.7" />
        <rect x="43" y="20" width="15" height="7" rx="3" fill="#ffffff" stroke="#a1a1aa" strokeWidth="0.7" />
        <rect x="33" y="24.5" width="14" height="4.5" rx="2" fill="#b66b4f" />
        <polygon points="16.5,29 63.5,29 66,42 14,42" fill="#b8ae9e" stroke="#e4dfd5" strokeWidth="0.7" />
        <polygon points="17,28.5 63,28.5 63.5,32 16.5,32" fill="#f2ece1" />
      </svg>
    );
  }

  if (key.includes('bed_upholstered') || key.includes('upholstered')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="14" y1="44" x2="14" y2="48" stroke="#78543a" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="66" y1="44" x2="66" y2="48" stroke="#78543a" strokeWidth="1.8" strokeLinecap="round" />
        <rect x="16" y="10" width="48" height="16" rx="3" fill="#334155" stroke="#94a3b8" strokeWidth="1" />
        <line x1="28" y1="11" x2="28" y2="25" stroke="#1e293b" strokeWidth="1" />
        <line x1="40" y1="11" x2="40" y2="25" stroke="#1e293b" strokeWidth="1" />
        <line x1="52" y1="11" x2="52" y2="25" stroke="#1e293b" strokeWidth="1" />
        <polygon points="17,25 63,25 68,45 12,45" fill="#1e293b" stroke="#64748b" strokeWidth="0.9" />
        <polygon points="19,24 61,24 64,33 16,33" fill="#f1f5f9" />
        <rect x="22" y="21" width="15" height="6.5" rx="2.8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.6" />
        <rect x="43" y="21" width="15" height="6.5" rx="2.8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.6" />
        <polygon points="16,31 64,31 66.5,43 13.5,43" fill="#475569" stroke="#94a3b8" strokeWidth="0.7" />
        <polygon points="16.5,30 63.5,30 64,33 16,33" fill="#e2e8f0" />
      </svg>
    );
  }

  if (key.includes('bed_platform') || key.includes('bed_minimalist') || category === 'bed') {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="12" y1="44" x2="12" y2="48" stroke="#5c3a21" strokeWidth="2" strokeLinecap="round" />
        <line x1="68" y1="44" x2="68" y2="48" stroke="#5c3a21" strokeWidth="2" strokeLinecap="round" />
        <rect x="14" y="14" width="52" height="11" rx="1.5" fill="#8b5a2b" stroke="#c49e6c" strokeWidth="0.9" />
        <line x1="16" y1="18" x2="64" y2="18" stroke="#5c3a21" strokeWidth="0.8" />
        <line x1="16" y1="21.5" x2="64" y2="21.5" stroke="#5c3a21" strokeWidth="0.8" />
        <polygon points="14,24 66,24 71,44 9,44" fill="#9e6d3b" stroke="#d4aa78" strokeWidth="0.8" />
        <polygon points="19,24 61,24 65,41 15,41" fill="#f4f1ea" stroke="#d6d3d1" strokeWidth="0.7" />
        <rect x="24" y="21.5" width="13" height="6" rx="2.5" fill="#ffffff" stroke="#d4d4d8" strokeWidth="0.6" />
        <rect x="43" y="21.5" width="13" height="6" rx="2.5" fill="#ffffff" stroke="#d4d4d8" strokeWidth="0.6" />
        <polygon points="16.5,31 63.5,31 65,41 15,41" fill="#d6c8b4" stroke="#e7dfd2" strokeWidth="0.6" />
      </svg>
    );
  }

  // ── 4. Sofas & Seating ──────────────────────────────────────────────────────
  if (key.includes('sofa_sectional') || key.includes('sectional')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="14" y1="36" x2="14" y2="41" stroke="#78543a" strokeWidth="1.5" />
        <line x1="48" y1="45" x2="48" y2="49" stroke="#78543a" strokeWidth="1.5" />
        <line x1="67" y1="45" x2="67" y2="49" stroke="#78543a" strokeWidth="1.5" />
        <rect x="13" y="14" width="54" height="10" rx="2.5" fill="#52525b" stroke="#a1a1aa" strokeWidth="0.8" />
        <line x1="31" y1="15" x2="31" y2="24" stroke="#27272a" strokeWidth="1" />
        <line x1="48" y1="15" x2="48" y2="24" stroke="#27272a" strokeWidth="1" />
        <rect x="13" y="24" width="17" height="12" rx="2" fill="#71717a" stroke="#a1a1aa" strokeWidth="0.8" />
        <rect x="31" y="24" width="16" height="12" rx="2" fill="#71717a" stroke="#a1a1aa" strokeWidth="0.8" />
        <rect x="48" y="24" width="20" height="21" rx="2.5" fill="#71717a" stroke="#a1a1aa" strokeWidth="0.8" />
        <rect x="10" y="20" width="4.5" height="16" rx="2" fill="#3f3f46" stroke="#71717a" strokeWidth="0.7" />
        <rect x="66.5" y="20" width="4.5" height="19" rx="2" fill="#3f3f46" stroke="#71717a" strokeWidth="0.7" />
        <rect x="15" y="19" width="6" height="6" rx="1.5" fill="#e5d9c7" transform="rotate(-12 18 22)" />
      </svg>
    );
  }

  if (key.includes('sofa_leather') || key.includes('leather')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="15" y1="41" x2="14" y2="46" stroke="#a1a1aa" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="65" y1="41" x2="66" y2="46" stroke="#a1a1aa" strokeWidth="1.6" strokeLinecap="round" />
        <rect x="16" y="14" width="15" height="12" rx="2.5" fill="#6b3014" stroke="#a35127" strokeWidth="0.8" />
        <rect x="32.5" y="14" width="15" height="12" rx="2.5" fill="#6b3014" stroke="#a35127" strokeWidth="0.8" />
        <rect x="49" y="14" width="15" height="12" rx="2.5" fill="#6b3014" stroke="#a35127" strokeWidth="0.8" />
        <rect x="11" y="37" width="58" height="4.5" rx="1.5" fill="#4c200d" />
        <rect x="16" y="25" width="15" height="12" rx="2.5" fill="#8d401d" stroke="#c26a3c" strokeWidth="0.8" />
        <rect x="32.5" y="25" width="15" height="12" rx="2.5" fill="#8d401d" stroke="#c26a3c" strokeWidth="0.8" />
        <rect x="49" y="25" width="15" height="12" rx="2.5" fill="#8d401d" stroke="#c26a3c" strokeWidth="0.8" />
        <rect x="10" y="21" width="6" height="20" rx="2.5" fill="#6b3014" stroke="#a35127" strokeWidth="0.8" />
        <rect x="64" y="21" width="6" height="20" rx="2.5" fill="#6b3014" stroke="#a35127" strokeWidth="0.8" />
        <rect x="17" y="20" width="6.5" height="6.5" rx="1.8" fill="#eae3d5" transform="rotate(-12 20 23)" />
        <rect x="56.5" y="20" width="6.5" height="6.5" rx="1.8" fill="#eae3d5" transform="rotate(12 60 23)" />
      </svg>
    );
  }

  if (category === 'sofa' || key.includes('sofa')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="15" y1="41" x2="14" y2="46" stroke="#8b5a2b" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="65" y1="41" x2="66" y2="46" stroke="#8b5a2b" strokeWidth="1.6" strokeLinecap="round" />
        <rect x="16" y="14" width="15" height="12" rx="2.5" fill="#52525b" stroke="#a1a1aa" strokeWidth="0.8" />
        <rect x="32.5" y="14" width="15" height="12" rx="2.5" fill="#52525b" stroke="#a1a1aa" strokeWidth="0.8" />
        <rect x="49" y="14" width="15" height="12" rx="2.5" fill="#52525b" stroke="#a1a1aa" strokeWidth="0.8" />
        <rect x="11" y="37" width="58" height="4.5" rx="1.5" fill="#3f3f46" />
        <rect x="16" y="25" width="15" height="12" rx="2.5" fill="#71717a" stroke="#d4d4d8" strokeWidth="0.7" />
        <rect x="32.5" y="25" width="15" height="12" rx="2.5" fill="#71717a" stroke="#d4d4d8" strokeWidth="0.7" />
        <rect x="49" y="25" width="15" height="12" rx="2.5" fill="#71717a" stroke="#d4d4d8" strokeWidth="0.7" />
        <rect x="10" y="21" width="6" height="20" rx="2.5" fill="#52525b" stroke="#a1a1aa" strokeWidth="0.8" />
        <rect x="64" y="21" width="6" height="20" rx="2.5" fill="#52525b" stroke="#a1a1aa" strokeWidth="0.8" />
        <rect x="17" y="20" width="6.5" height="6.5" rx="1.8" fill="#e6dccd" transform="rotate(-12 20 23)" />
        <rect x="56.5" y="20" width="6.5" height="6.5" rx="1.8" fill="#e6dccd" transform="rotate(12 60 23)" />
      </svg>
    );
  }

  if (category === 'armchair' || key.includes('armchair')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="25" y1="39" x2="22" y2="48" stroke="#8b5a2b" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="55" y1="39" x2="58" y2="48" stroke="#8b5a2b" strokeWidth="1.8" strokeLinecap="round" />
        <rect x="24" y="12" width="32" height="15" rx="4" fill="#273558" stroke="#64748b" strokeWidth="0.9" />
        <rect x="19" y="21" width="6.5" height="19" rx="3" fill="#1e293b" stroke="#64748b" strokeWidth="0.8" />
        <rect x="54.5" y="21" width="6.5" height="19" rx="3" fill="#1e293b" stroke="#64748b" strokeWidth="0.8" />
        <rect x="25.5" y="26" width="29" height="13.5" rx="3" fill="#334155" stroke="#94a3b8" strokeWidth="0.8" />
        <rect x="31" y="21" width="18" height="6.5" rx="2.5" fill="#e6dccd" />
      </svg>
    );
  }

  if (key.includes('office') || key.includes('mesh')) {
    const isHighBack = key.includes('mesh');
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        {isHighBack && (
          <rect x="33" y="8" width="14" height="5.5" rx="2.5" fill="#27272a" stroke="#71717a" strokeWidth="0.8" />
        )}
        <rect x="28" y={isHighBack ? 15 : 13} width="24" height="17" rx="3.5" fill="#27272a" stroke="#71717a" strokeWidth="1" />
        <line x1="31" y1={isHighBack ? 20 : 18} x2="49" y2={isHighBack ? 20 : 18} stroke="#52525b" strokeWidth="0.8" strokeDasharray="2 2" />
        <line x1="31" y1={isHighBack ? 25 : 23} x2="49" y2={isHighBack ? 25 : 23} stroke="#52525b" strokeWidth="0.8" strokeDasharray="2 2" />
        <path d="M23 27 L27 27 L27 35" stroke="#a1a1aa" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M57 27 L53 27 L53 35" stroke="#a1a1aa" strokeWidth="1.4" strokeLinecap="round" />
        <rect x="26" y="32" width="28" height="7" rx="2.5" fill="#3f3f46" stroke="#a1a1aa" strokeWidth="0.8" />
        <line x1="40" y1="39" x2="40" y2="44" stroke="#a1a1aa" strokeWidth="2.2" />
        <line x1="40" y1="44" x2="27" y2="48" stroke="#a1a1aa" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="40" y1="44" x2="53" y2="48" stroke="#a1a1aa" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="40" y1="44" x2="40" y2="49" stroke="#a1a1aa" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="27" cy="48.5" r="1.4" fill="#71717a" />
        <circle cx="53" cy="48.5" r="1.4" fill="#71717a" />
        <circle cx="40" cy="49.5" r="1.4" fill="#71717a" />
      </svg>
    );
  }

  if (category === 'chair' || key.includes('chair')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="29" y1="14" x2="29" y2="31" stroke="#8b5a2b" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="51" y1="14" x2="51" y2="31" stroke="#8b5a2b" strokeWidth="1.8" strokeLinecap="round" />
        <rect x="26" y="13" width="28" height="9" rx="3" fill="#c49e6c" stroke="#e2c295" strokeWidth="0.9" />
        <rect x="24" y="30" width="32" height="5.5" rx="2" fill="#c49e6c" stroke="#e2c295" strokeWidth="0.8" />
        <line x1="28" y1="35.5" x2="24" y2="48" stroke="#8b5a2b" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="52" y1="35.5" x2="56" y2="48" stroke="#8b5a2b" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="33" y1="35.5" x2="31" y2="45" stroke="#6b4423" strokeWidth="1.3" strokeLinecap="round" />
        <line x1="47" y1="35.5" x2="49" y2="45" stroke="#6b4423" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }

  if (category === 'pouf' || key.includes('pouf') || key.includes('ottoman')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <ellipse cx="40" cy="41.5" rx="17" ry="6.5" fill="#4a301f" />
        <path d="M20 26 C20 20 60 20 60 26 L60 37 C60 43 20 43 20 37 Z" fill="#d8cebe" stroke="#a89f91" strokeWidth="0.9" />
        <ellipse cx="40" cy="25.5" rx="20" ry="8.5" fill="#eae3d5" stroke="#b66b4f" strokeWidth="1" />
        <circle cx="40" cy="25.5" r="2.2" fill="#b66b4f" />
      </svg>
    );
  }

  // ── 5. Storage & Nightstands ────────────────────────────────────────────────
  if (category === 'wardrobe' || key.includes('wardrobe')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <rect x="25" y="45" width="30" height="3.5" rx="0.8" fill="#09090b" />
        <rect x="22" y="8" width="36" height="38" rx="1.8" fill="#5c3a21" stroke="#a67c4e" strokeWidth="1" />
        <rect x="24" y="10" width="15.2" height="34" rx="1" fill="#7c4e2a" stroke="#291a0d" strokeWidth="0.8" />
        <rect x="40.8" y="10" width="15.2" height="34" rx="1" fill="#7c4e2a" stroke="#291a0d" strokeWidth="0.8" />
        <line x1="37.2" y1="22" x2="37.2" y2="33" stroke="#d4af37" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="42.8" y1="22" x2="42.8" y2="33" stroke="#d4af37" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (category === 'bookshelf' || key.includes('bookshelf')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <rect x="26" y="46" width="28" height="2.5" fill="#09090b" />
        <rect x="24" y="9" width="32" height="37" rx="1.5" fill="#141312" stroke="#c49e6c" strokeWidth="1.4" />
        <line x1="24" y1="16.4" x2="56" y2="16.4" stroke="#c49e6c" strokeWidth="1.1" />
        <line x1="24" y1="23.8" x2="56" y2="23.8" stroke="#c49e6c" strokeWidth="1.1" />
        <line x1="24" y1="31.2" x2="56" y2="31.2" stroke="#c49e6c" strokeWidth="1.1" />
        <line x1="24" y1="38.6" x2="56" y2="38.6" stroke="#c49e6c" strokeWidth="1.1" />
        <line x1="35" y1="9" x2="35" y2="16.4" stroke="#a67c4e" strokeWidth="1" />
        <line x1="45" y1="16.4" x2="45" y2="23.8" stroke="#a67c4e" strokeWidth="1" />
        <line x1="35" y1="23.8" x2="35" y2="31.2" stroke="#a67c4e" strokeWidth="1" />
        <line x1="45" y1="31.2" x2="45" y2="38.6" stroke="#a67c4e" strokeWidth="1" />
        <rect x="27" y="18.5" width="3" height="5" fill="#eae3d5" />
        <rect x="30.5" y="19" width="2.8" height="4.5" fill="#b86448" />
        <rect x="47" y="33" width="3" height="5.2" fill="#eae3d5" />
        <rect x="50.5" y="33.5" width="2.8" height="4.7" fill="#64748b" />
      </svg>
    );
  }

  if (category === 'nightstand' || key.includes('nightstand')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="29" y1="38" x2="26.5" y2="48" stroke="#52525b" strokeWidth="1.7" strokeLinecap="round" />
        <line x1="51" y1="38" x2="53.5" y2="48" stroke="#52525b" strokeWidth="1.7" strokeLinecap="round" />
        <rect x="25" y="16" width="30" height="22" rx="1.8" fill="#8b5a2b" stroke="#c49e6c" strokeWidth="0.9" />
        <rect x="24" y="15" width="32" height="3" rx="1" fill="#c49e6c" />
        <rect x="27" y="19.5" width="26" height="7.5" rx="1" fill="#a67c4e" stroke="#291a0d" strokeWidth="0.7" />
        <rect x="27" y="28.5" width="26" height="7.5" rx="1" fill="#a67c4e" stroke="#291a0d" strokeWidth="0.7" />
        <circle cx="40" cy="23.2" r="1.5" fill="#d4af37" />
        <circle cx="40" cy="32.2" r="1.5" fill="#d4af37" />
      </svg>
    );
  }

  if (key.includes('tv_console') || key.includes('console')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="19" y1="44" x2="18" y2="48" stroke="#71717a" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="61" y1="44" x2="62" y2="48" stroke="#71717a" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="14" y="32" width="52" height="12.5" rx="1.5" fill="#6b4423" stroke="#a67c4e" strokeWidth="0.9" />
        <line x1="31.3" y1="33" x2="31.3" y2="43.5" stroke="#291a0d" strokeWidth="0.9" />
        <line x1="48.6" y1="33" x2="48.6" y2="43.5" stroke="#291a0d" strokeWidth="0.9" />
        <line x1="20" y1="35" x2="25" y2="35" stroke="#d4af37" strokeWidth="1.1" strokeLinecap="round" />
        <line x1="37.5" y1="35" x2="42.5" y2="35" stroke="#d4af37" strokeWidth="1.1" strokeLinecap="round" />
        <line x1="55" y1="35" x2="60" y2="35" stroke="#d4af37" strokeWidth="1.1" strokeLinecap="round" />
        <rect x="33" y="30.5" width="14" height="1.5" fill="#52525b" />
        <rect x="38.5" y="27.5" width="3" height="3.5" fill="#52525b" />
        <rect x="20" y="10" width="40" height="18" rx="1.5" fill="#0c0e14" stroke="#52525b" strokeWidth="1.1" />
        <path d="M22 12 L38 12 L27 26 L22 26 Z" fill="#ffffff" opacity="0.06" />
      </svg>
    );
  }

  if (key.includes('coat_rack') || key.includes('coat')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <ellipse cx="40" cy="46.5" rx="10" ry="3.2" fill="#8b5a2b" stroke="#c49e6c" strokeWidth="0.8" />
        <line x1="40" y1="11" x2="40" y2="46" stroke="#c49e6c" strokeWidth="2.4" strokeLinecap="round" />
        <line x1="40" y1="16" x2="48" y2="12.5" stroke="#8b5a2b" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="40" y1="20" x2="32" y2="16.5" stroke="#8b5a2b" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="40" y1="25" x2="47.5" y2="21.5" stroke="#8b5a2b" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="40" y1="30" x2="32.5" y2="27" stroke="#8b5a2b" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="48.3" cy="12.3" r="1.2" fill="#d4af37" />
        <circle cx="31.7" cy="16.3" r="1.2" fill="#d4af37" />
        <circle cx="47.8" cy="21.3" r="1.2" fill="#d4af37" />
        <circle cx="32.2" cy="26.8" r="1.2" fill="#d4af37" />
      </svg>
    );
  }

  // ── 6. Desks & Tables ───────────────────────────────────────────────────────
  if (key.includes('desk_minimal')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <path d="M16 28 L16 46 L23 44 L23 28" stroke="#94a3b8" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M64 28 L64 46 L57 44 L57 28" stroke="#94a3b8" strokeWidth="1.6" strokeLinejoin="round" />
        <line x1="23" y1="37" x2="57" y2="37" stroke="#64748b" strokeWidth="1.1" />
        <polygon points="16,20 64,20 69,28 11,28" fill="#f7f5f0" stroke="#cbd5e1" strokeWidth="1" />
        <rect x="11" y="28" width="58" height="2.6" rx="0.8" fill="#d6d3d1" />
      </svg>
    );
  }

  if (key.includes('desk_wooden') || category === 'desk') {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="16" y1="29" x2="15" y2="47" stroke="#52525b" strokeWidth="2" strokeLinecap="round" />
        <line x1="22" y1="29" x2="21.5" y2="44" stroke="#3f3f46" strokeWidth="1.4" strokeLinecap="round" />
        <line x1="16" y1="41" x2="22" y2="39" stroke="#52525b" strokeWidth="1.2" />
        <rect x="46" y="29" width="19" height="16" rx="1.5" fill="#8b5a2b" stroke="#c49e6c" strokeWidth="0.8" />
        <line x1="47" y1="37" x2="64" y2="37" stroke="#291a0d" strokeWidth="1" />
        <line x1="52" y1="32.5" x2="59" y2="32.5" stroke="#d4af37" strokeWidth="1.3" strokeLinecap="round" />
        <line x1="52" y1="40.5" x2="59" y2="40.5" stroke="#d4af37" strokeWidth="1.3" strokeLinecap="round" />
        <line x1="49" y1="45" x2="49" y2="48" stroke="#52525b" strokeWidth="1.4" />
        <line x1="62" y1="45" x2="62" y2="48" stroke="#52525b" strokeWidth="1.4" />
        <polygon points="15,19 65,19 69,28 11,28" fill="#c49e6c" stroke="#e2c295" strokeWidth="0.9" />
        <rect x="11" y="28" width="58" height="2.8" rx="0.8" fill="#8b5a2b" />
      </svg>
    );
  }

  if (key.includes('coffee_glass') || key.includes('glass')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <polygon points="16,44 64,44 60,39 20,39" fill="none" stroke="#94a3b8" strokeWidth="1.2" />
        <line x1="16" y1="33" x2="16" y2="44" stroke="#cbd5e1" strokeWidth="1.7" />
        <line x1="64" y1="33" x2="64" y2="44" stroke="#cbd5e1" strokeWidth="1.7" />
        <line x1="20" y1="26" x2="20" y2="39" stroke="#64748b" strokeWidth="1.2" />
        <line x1="60" y1="26" x2="60" y2="39" stroke="#64748b" strokeWidth="1.2" />
        <polygon points="19,23 61,23 67,33 13,33" fill="rgba(186, 230, 253, 0.28)" stroke="#7dd3fc" strokeWidth="1" />
        <line x1="23" y1="25.5" x2="45" y2="25.5" stroke="#e0f2fe" strokeWidth="1.1" strokeLinecap="round" opacity="0.8" />
      </svg>
    );
  }

  if (key.includes('dining_round') || key.includes('round')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <ellipse cx="40" cy="45.5" rx="14" ry="4" fill="#6b4423" stroke="#a67c4e" strokeWidth="0.8" />
        <polygon points="36.5,29 43.5,29 45.5,44 34.5,44" fill="#5c3a21" />
        <ellipse cx="40" cy="24" rx="25" ry="10.5" fill="#7c4e2a" stroke="#c49e6c" strokeWidth="1" />
        <ellipse cx="40" cy="22.8" rx="24" ry="9.5" fill="#9e6d3b" />
      </svg>
    );
  }

  if (category === 'table' || key.includes('coffee') || key.includes('table')) {
    return (
      <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <rect width="80" height="56" rx="6" fill="#18181b" />
        <line x1="16" y1="31" x2="14" y2="46" stroke="#8b5a2b" strokeWidth="1.9" strokeLinecap="round" />
        <line x1="64" y1="31" x2="66" y2="46" stroke="#8b5a2b" strokeWidth="1.9" strokeLinecap="round" />
        <polygon points="18,37 62,37 65,41 15,41" fill="#6b4423" stroke="#a67c4e" strokeWidth="0.8" />
        <polygon points="17,21 63,21 68,30 12,30" fill="#c49e6c" stroke="#e2c295" strokeWidth="0.9" />
        <rect x="12" y="30" width="56" height="2.8" rx="0.8" fill="#8b5a2b" />
      </svg>
    );
  }

  // ── Generic Fallback ────────────────────────────────────────────────────────
  return (
    <svg viewBox="0 0 80 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <rect width="80" height="56" rx="6" fill="#18181b" />
      <rect x="24" y="16" width="32" height="24" rx="3" fill="#3f3f46" stroke="#71717a" strokeWidth="1" />
      <line x1="24" y1="28" x2="56" y2="28" stroke="#52525b" strokeWidth="0.8" />
    </svg>
  );
}
