import type { CategoryRecord, DepartmentRecord } from './studentTypes';
import type { TicketPriority } from '@/types/domain';

export interface SmartIssueAnalysis {
  title: string;
  departmentId: string;
  departmentName: string;
  categoryId: string;
  categoryName: string;
  locationDetail: string;
  priority: TicketPriority;
  matchedByKeywords: boolean;
}

const DEPT_RULES: Array<{
  deptCode: string;
  catCode: string;
  priority: TicketPriority;
  keywords: RegExp;
}> = [
  {
    deptCode: 'ELECTRICAL',
    catCode: 'ELEC_POWER',
    priority: 'critical',
    keywords:
      /\b(spark|sparks|sparking|short\s*circuit|electric\s*shock|fire|smoke|live\s*wire|power\s*outage|no\s*power|current\s*illai|current\s*illa|blackout|mcb|trip)\b|மின்சார|தீ|புகை/i,
  },
  {
    deptCode: 'WATER_SANITATION',
    catCode: 'WATER_DRINKING',
    priority: 'high',
    keywords:
      /\b(drinking\s*water|ro\s*water|water\s*cooler|dispenser|kudineer)\b|குடிநீர்/i,
  },
  {
    deptCode: 'WATER_SANITATION',
    catCode: 'WATER_PLUMBING',
    priority: 'high',
    keywords:
      /\b(water\s*leak|water\s*leakage|leakage|leaking|tap|pipe|flush|toilet|washroom|restroom|bathroom|sanitation|water|thanni)\b|தண்ணீர்|கழிப்பறை/i,
  },
  {
    deptCode: 'IT_NETWORK',
    catCode: 'IT_WIFI',
    priority: 'high',
    keywords:
      /\b(wifi|wi-fi|internet|network|lan|router|ethernet|slow\s*net|no\s*signal|connectivity|net\s*illa|net\s*slow)\b/i,
  },
  {
    deptCode: 'IT_NETWORK',
    catCode: 'IT_HARDWARE',
    priority: 'medium',
    keywords:
      /\b(computer|pc|laptop|keyboard|mouse|monitor|cpu|printer|hardware|system\s*\d*|lab\s*pc|desktop)\b/i,
  },
  {
    deptCode: 'IT_NETWORK',
    catCode: 'IT_PROJECTOR',
    priority: 'medium',
    keywords:
      /\b(projector|smart\s*board|hdmi|speaker|audio|mic|microphone|av)\b/i,
  },
  {
    deptCode: 'ELECTRICAL',
    catCode: 'ELEC_FANS_LIGHTS',
    priority: 'medium',
    keywords:
      /\b(fan|light|tube\s*light|bulb|ac|air\s*conditioner|cooling)\b|மின்விசிறி|விளக்கு/i,
  },
  {
    deptCode: 'ELECTRICAL',
    catCode: 'ELEC_SOCKETS',
    priority: 'high',
    keywords: /\b(switch|socket|plug|plug\s*point|wire|wiring|charger\s*point)\b/i,
  },
  {
    deptCode: 'HOUSEKEEPING',
    catCode: 'HK_CLASSROOM',
    priority: 'low',
    keywords:
      /\b(clean|cleaning|dirty|dust|garbage|waste|trash|sweep|mop|smell|bad\s*odor|spill)\b|சுத்தம்/i,
  },
  {
    deptCode: 'CLASSROOM_MAINT',
    catCode: 'CLASS_FURNITURE',
    priority: 'low',
    keywords:
      /\b(desk|bench|chair|table|podium|board|blackboard|whiteboard|door|window|lock|hinge|broken\s*chair)\b/i,
  },
  {
    deptCode: 'CIVIL_INFRA',
    catCode: 'CIVIL_WALL',
    priority: 'medium',
    keywords:
      /\b(wall|ceiling|roof|seepage|crack|floor|tile|plaster|stair|drain|drainage)\b/i,
  },
];

const LOCATION_PATTERNS: RegExp[] = [
  /\b(?:lh|lt|cr|room|rm|hall|lab)\s*[-#:]?\s*[a-z0-9]{1,8}(?:\s+(?:classroom|lab|hall))?/gi,
  /\b(?:alpha|beta|gamma|cse|it|ece|eee|mech|ai|cyber|physics|chemistry|english|computer|cad)\s+lab(?:\s*(?:system|pc|no\.?|#)?\s*\d+)?/gi,
  /\b(?:ground|first|second|third|fourth|1st|2nd|3rd|4th)\s+floor(?:\s+[a-z0-9-]+){0,3}/gi,
  /\b(?:boys|girls|men|women|staff|student)?\s*(?:hostel|block\s*[a-z0-9]+|restroom|washroom|toilet|bathroom|canteen|library|auditorium|corridor|parking|main\s*gate)(?:\s*(?:room|no\.?|#)?\s*[a-z0-9-]+)?/gi,
  /\bsystem\s*(?:number|no\.?|#)?\s*\d+/gi,
];

export function extractLocationFromText(text: string): string {
  const matches: string[] = [];
  for (const pattern of LOCATION_PATTERNS) {
    const found = text.match(pattern);
    if (found) {
      for (const raw of found) {
        const cleaned = raw.replace(/\s+/g, ' ').trim();
        if (cleaned.length >= 2 && !matches.some((m) => m.toLowerCase() === cleaned.toLowerCase())) {
          matches.push(cleaned);
        }
      }
    }
  }
  return matches.slice(0, 3).join(', ');
}

export function detectPriorityFromText(text: string, defaultPriority: TicketPriority): TicketPriority {
  if (
    /\b(spark|short\s*circuit|electric\s*shock|fire|smoke|emergency|urgent|immediately|critical|blackout|no\s*power|collapsed)\b/i.test(
      text,
    )
  ) {
    return 'critical';
  }
  if (
    /\b(leak|leakage|flood|no\s*water|wifi\s*down|network\s*down|not\s*working\s*at\s*all|major)\b/i.test(
      text,
    )
  ) {
    return 'high';
  }
  return defaultPriority;
}

export function analyzeIssueInput(params: {
  text: string;
  imageNames?: string[];
  existingLocation?: string;
  departments: DepartmentRecord[];
  categories: CategoryRecord[];
}): SmartIssueAnalysis {
  const { text, imageNames = [], existingLocation = '', departments, categories } = params;
  const imageText = imageNames.map((n) => n.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')).join(' ');
  const combined = `${text} ${existingLocation} ${imageText}`.trim();

  const matchedRule = DEPT_RULES.find((rule) => rule.keywords.test(combined));
  const dept =
    (matchedRule && departments.find((d) => d.code === matchedRule.deptCode)) ??
    departments[0];

  const deptId = dept ? dept.id || dept.code : '';
  const deptName = dept?.name ?? '';

  const cat =
    (matchedRule && categories.find((c) => c.code === matchedRule.catCode)) ??
    categories.find((c) => c.department_id === deptId) ??
    categories[0];

  const extractedLoc = existingLocation.trim() || extractLocationFromText(text);
  const basePriority: TicketPriority = matchedRule?.priority ?? 'medium';
  const priority = detectPriorityFromText(combined, basePriority);

  const rawSummary = text.replace(/\s+/g, ' ').trim();
  const conciseTitle =
    rawSummary.length > 0
      ? rawSummary.length > 72
        ? `${rawSummary.slice(0, 69).trimEnd()}...`
        : rawSummary
      : cat?.name
        ? `${cat.name} Issue${extractedLoc ? ` — ${extractedLoc}` : ''}`
        : 'Campus Maintenance Issue';

  return {
    title: conciseTitle,
    departmentId: deptId,
    departmentName: deptName,
    categoryId: cat?.id ?? '',
    categoryName: cat?.name ?? '',
    locationDetail: extractedLoc,
    priority,
    matchedByKeywords: Boolean(matchedRule),
  };
}

export function getSelfResolutionTips(params: {
  text: string;
  categoryName?: string | null;
  departmentName?: string | null;
}): string[] {
  const combined = `${params.text} ${params.categoryName ?? ''} ${params.departmentName ?? ''}`.toLowerCase();

  if (/\b(wifi|wi-fi|internet|network|lan|router|connectivity|net)\b/.test(combined)) {
    return [
      'Turn Wi-Fi off and back on (or switch Airplane Mode on for 5 seconds).',
      'Check if the LAN/Ethernet cable is plugged in tightly with a blinking port light.',
      'Forget the campus Wi-Fi network and reconnect using your institutional login.',
      'Restart your laptop/PC once and check if nearby systems also face the same issue.',
    ];
  }
  if (/\b(computer|pc|laptop|monitor|keyboard|mouse|hardware|system|desktop)\b/.test(combined)) {
    return [
      'Check that the CPU, monitor power cables, and wall switch are turned ON.',
      'Unplug and reconnect the keyboard, mouse, or display (VGA/HDMI) cable.',
      'Perform a clean restart by holding the power button only if the screen is frozen.',
      'Do not open the CPU cabinet; wait for IT support if hardware beeps or smells.',
    ];
  }
  if (/\b(projector|smart\s*board|hdmi|speaker|audio|mic)\b/.test(combined)) {
    return [
      'Ensure both the projector power switch and the wall socket are turned ON.',
      'Verify the HDMI/VGA cable is firmly connected to your laptop.',
      'Press Windows + P (or Display Settings) and choose Duplicate or Extend.',
      'Use the projector remote to select the matching Input Source (HDMI 1 / VGA).',
    ];
  }
  if (/\b(spark|short\s*circuit|shock|fire|smoke|live\s*wire|mcb|power\s*outage|no\s*power)\b/.test(combined)) {
    return [
      'Stay away from sparking switches, wet floors, or exposed wires immediately.',
      'Do NOT touch the main panel or pour water on any electrical spark.',
      'Turn off nearby non-essential appliances if it is safe to do so.',
      'Alert nearby students/staff to keep clear until the Electrical technician arrives.',
    ];
  }
  if (/\b(fan|light|bulb|ac|switch|socket|electrical)\b/.test(combined)) {
    return [
      'Check if the main room switchboard or regulator knob is turned ON.',
      'Verify whether adjacent fans/lights in the same room are working.',
      'Avoid plugging multiple heavy adapters into a loose wall socket.',
      'Turn off the faulty switch until maintenance inspects the wiring.',
    ];
  }
  if (/\b(water|leak|leakage|tap|pipe|toilet|washroom|restroom|drinking|ro)\b/.test(combined)) {
    return [
      'Close the nearby stop-valve or tap gently if water is overflowing.',
      'Place a warning sign or keep the wet floor clear to prevent slipping.',
      'Avoid using the affected washroom stall or dispenser until repaired.',
      'If drinking water tastes/looks unusual, switch to the nearest backup cooler.',
    ];
  }
  if (/\b(clean|dirty|dust|garbage|waste|trash|housekeeping|spill)\b/.test(combined)) {
    return [
      'Keep bags and books away from the spill or soiled area.',
      'Use the nearest covered dustbin for dry waste in the meantime.',
      'Alert classmates to avoid walking over wet or slippery spots.',
      'Housekeeping staff will sanitize and clear the area shortly.',
    ];
  }
  if (/\b(desk|bench|chair|table|door|window|board|furniture|wall|ceiling|floor)\b/.test(combined)) {
    return [
      'Do not sit on or lean against any cracked chair, bench, or loose railing.',
      'Move nearby items aside if there is minor plaster dust or a loose hinge.',
      'Keep doors/windows closed safely if a latch or glass frame is damaged.',
      'Maintenance staff will inspect and repair the fixture.',
    ];
  }

  return [
    'Ensure the affected area is safe and keep others informed if needed.',
    'Note the exact room or equipment number so technicians can locate it quickly.',
    'Avoid forcing switches, valves, or equipment that appear jammed.',
    'Track live progress updates right here until the issue is resolved.',
  ];
}
