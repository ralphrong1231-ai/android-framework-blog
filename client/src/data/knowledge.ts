// 知识点汇总：28 个模块的问题/答案/讲解/背诵关键词。
// 管理员在页面内增删改的知识点以覆盖层（kpOverrides）形式从服务端下发，
// rebuildKnowledge 把覆盖层合并进 KNOWLEDGE/ALL_KP，全部页面读合并后的数据。
import { KP_1_5, type KP } from "./knowledge1";
import { KP_6_10 } from "./knowledge2";
import { KP_11_20 } from "./knowledge3";
import { KP_21_28 } from "./knowledge4";

export type { KP };

const BASE: Record<number, KP[]> = {
  ...KP_1_5,
  ...KP_6_10,
  ...KP_11_20,
  ...KP_21_28,
};

export const KNOWLEDGE: Record<number, KP[]> = {};
export interface KpRef {
  moduleId: number;
  index: number;
  kp: KP;
  id: string; // 稳定身份：内置 kp-<模块>-<序号>，自定义 custom-…
  isCustom?: boolean;
}
export const ALL_KP: KpRef[] = [];
export let TOTAL_KP = 0;
export const DELETED_KP = new Set<string>();

export interface KpOverride {
  key: string;
  moduleId: number;
  question: string;
  answer: string;
  detail: string;
  keywords: string;
  extra: string;
  isReal: boolean;
  deleted: boolean;
  isCustom: boolean;
}

export const kpKey = (moduleId: number, index: number) => `kp-${moduleId}-${index}`;

export function rebuildKnowledge(overrides: KpOverride[] = []) {
  for (const key of Object.keys(KNOWLEDGE)) delete KNOWLEDGE[Number(key)];
  ALL_KP.length = 0;
  DELETED_KP.clear();
  const byKey = new Map(overrides.map((o) => [o.key, o]));
  const customByModule = new Map<number, KpOverride[]>();
  for (const o of overrides) {
    if (o.isCustom && !o.deleted) {
      const arr = customByModule.get(o.moduleId) ?? [];
      arr.push(o);
      customByModule.set(o.moduleId, arr);
    }
  }
  for (const [midStr, arr] of Object.entries(BASE)) {
    const moduleId = Number(midStr);
    const merged: KP[] = arr.map((kp, index) => {
      const o = byKey.get(kpKey(moduleId, index));
      if (!o) return kp;
      if (o.deleted) {
        DELETED_KP.add(o.key);
        return kp; // 保留槽位，序号不漂移；列表与题池按 DELETED_KP 过滤
      }
      const extra = o.isReal && !o.extra.includes("真题")
        ? `真题：${o.extra}`.trim()
        : o.extra;
      return [o.question, o.answer, o.detail, o.keywords, extra || undefined] as KP;
    });
    const customs = (customByModule.get(moduleId) ?? []).sort((a, b) => a.key.localeCompare(b.key));
    for (const o of customs) {
      const extra = o.isReal && !o.extra.includes("真题") ? `真题：${o.extra}`.trim() : o.extra;
      merged.push([o.question, o.answer, o.detail, o.keywords, extra || undefined] as KP);
    }
    KNOWLEDGE[moduleId] = merged;
    merged.forEach((kp, index) => {
      const custom = customs[index - arr.length];
      const id = custom ? custom.key : kpKey(moduleId, index);
      if (DELETED_KP.has(id)) return;
      ALL_KP.push({ moduleId, index, kp, id, isCustom: !!custom });
    });
  }
  TOTAL_KP = ALL_KP.length;
}

rebuildKnowledge();
