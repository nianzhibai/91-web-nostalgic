import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const pageSource = readFileSync(new URL("../src/admin/TelegramPage.tsx", import.meta.url), "utf8");

test("a passing connection test is confirmed on its button, not by a toast", () => {
  assert.match(pageSource, /const passed = await run\("test"[\s\S]*?setTestPassed\(passed\)/);
  assert.match(pageSource, /\{testPassed \? "连接正常" : "测试连接"\}/);
  assert.match(pageSource, /window\.setTimeout\(\(\) => setTestPassed\(false\), TEST_PASSED_FEEDBACK_MS\)/);
  assert.match(pageSource, /<span className="sr-only" role="status" aria-live="polite">\s*\{testPassed \? "连接正常" : ""\}/);
  assert.doesNotMatch(pageSource, /已连接 @/);
});
