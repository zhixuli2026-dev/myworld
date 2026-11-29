// Node 测试通用断言工具
export function makeAssert() {
  let pass = 0, fail = 0;
  const ok = (cond, msg) => {
    if (cond) pass++;
    else { fail++; console.error('❌ FAIL:', msg); }
  };
  const summary = () => {
    console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} 通过, ${fail} 失败`);
    process.exit(fail > 0 ? 1 : 0);
  };
  return { ok, summary };
}
