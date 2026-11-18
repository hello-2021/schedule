/**
 * 学生黑话词库。
 *
 * 这份东西不是给程序做匹配用的——它会被拼进 system prompt，
 * 模型看到「数1」就知道要写成「高等数学（1）」。
 * 所以改词库不用改代码，加一行就生效。
 *
 * 用户的个人课程表（含别名）会追加在这份通用词库后面，
 * 优先级更高，因为那是这个人这学期真实在修的课。
 */

export interface GlossaryEntry {
  from: string;
  to: string;
}

export const STUDENT_GLOSSARY: GlossaryEntry[] = [
  { from: '数1', to: '高等数学（1）' },
  { from: '数2', to: '高等数学（2）' },
  { from: '高数', to: '高等数学' },
  { from: '线代', to: '线性代数' },
  { from: '概统', to: '概率论与数理统计' },
  { from: '大物', to: '大学物理' },
  { from: '大英', to: '大学英语' },
  { from: '马原', to: '马克思主义基本原理' },
  { from: '毛概', to: '毛泽东思想和中国特色社会主义理论体系概论' },
  { from: '近代史', to: '中国近现代史纲要' },
  { from: '思修', to: '思想道德与法治' },
  { from: '形策', to: '形势与政策' },
  { from: '数电', to: '数字电子技术' },
  { from: '模电', to: '模拟电子技术' },
  { from: '计网', to: '计算机网络' },
  { from: '操统', to: '操作系统' },
  { from: '四级', to: '大学英语四级考试' },
  { from: '六级', to: '大学英语六级考试' },
  { from: '期中考', to: '期中考试' },
  { from: '期末考', to: '期末考试' },
  { from: '晚自习', to: '晚自习' },
  { from: '早八', to: '上午第一节课' },
];

/** 合并：个人课程表优先，通用词库兜底 */
export function buildGlossary(courses: Array<{ name: string; aliases: string[] }>): GlossaryEntry[] {
  const personal: GlossaryEntry[] = [];
  for (const c of courses) {
    for (const a of c.aliases) {
      if (a?.trim()) personal.push({ from: a.trim(), to: c.name });
    }
  }
  return [...personal, ...STUDENT_GLOSSARY];
}
