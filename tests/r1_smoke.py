"""Run with python3 tests/r1_smoke.py using Playwright and installed Chromium."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import shutil
import threading

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HISTORY_BUTTON = '[onclick="openPromptHistoryModal()"]'
GENERATE = '[onclick="generatePrompt()"]'
RESULT = '#promptResultModal'
DATA = '#userDataInput'
DIV_DATA = '#divisionalDataInput'
DIV_COPY = '#copyDivisionalButton'
DIV_OUTPUT = '#divisionalPromptOutput'
DIV_GENERATE = '#generateDivisionalButton'
# 204 outputs from the independently checked R2 working tree, before D05/D11.
R2_THEME_MATRIX_SHA256 = '9b66fdfa5cc3a75b6d4c24bc1ae932cef13a0ea1db1c322623a4f0fdf9d674fe'
RAW = " \n$& $1 $$ $` $' (测试) 【段落】\n日本語 العربية 🌙\n "


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def check_matrix(page):
    matrix = page.evaluate("""() => {
        let scenes = 0, questions = 0;
        const beforeScenarioNotes = [];
        for (const [topic, config] of Object.entries(SCENARIO_CONFIG)) {
            for (const [key, scene] of Object.entries(config.subtopics)) {
                scenes++;
                const ids = scene.questions.map(q => q.id);
                questions += ids.length;
                if (new Set(ids).size !== ids.length || ids.some(id => !scene.answerMap[id])) return false;
                const details = getDataTagsWithDetails(topic, key);
                const requirements = buildDataRequirementsBlock(topic, key);
                if (![...details.required, ...details.optional].every(tag =>
                    tag.desc && requirements.includes(tag.label))) return false;
                if (!['必选数据', '可选数据', '无法可靠完成', '说明受影响',
                    '不得自行编造、推算或补全', '数据不足规则优先'].every(x => requirements.includes(x))) return false;
                const note = scene.dataExplain?.trim();
                const expectedLine = note ? '场景资料说明：' + note : '';
                const noteLines = requirements.split('\\n').filter(line => line.startsWith('场景资料说明：'));
                if (JSON.stringify(noteLines) !== JSON.stringify(note ? [expectedLine] : [])) {
                    throw new Error('D11 Duplicated or missing scenario note: ' + topic + '/' + key);
                }
                for (const choice of [ids, ...ids.map(id => [id])]) {
                    const value = renderPrompt(topic, key, choice);
                    if (value.split('【星盘数据】').length !== 2 ||
                        !value.includes(requirements) ||
                        !value.includes('【输出要求】') ||
                        !value.includes('请在此处粘贴') ||
                        scene.questions.some(q =>
                            value.includes('问题「' + q.label + '」') !== choice.includes(q.id))) return false;
                    // Remove only the new, verified line from the actual output.
                    const original = expectedLine ? value.replace(expectedLine + '\\n', '') : value;
                    beforeScenarioNotes.push([topic, key, choice, original]);
                }
            }
        }
        const all = (topic, key) => renderPrompt(topic, key,
            SCENARIO_CONFIG[topic].subtopics[key].questions.map(q => q.id));
        const surgery = all('health', 'surgery');
        const investment = all('wealth', 'investment');
        const synastry = all('love', 'synastry');
        if (scenes !== 30 || questions !== 174 ||
            !synastry.includes('未发现明显关联') ||
            !synastry.includes('资料不足时说明无法判断') ||
            !surgery.includes('不依据星盘判断是否需要手术或二次手术') ||
            surgery.includes('锁定最佳手术窗口') ||
            !investment.includes('分析不能替代专业金融判断') ||
            investment.includes('锁定买入与卖出的关键时间窗口')) return false;
        return JSON.stringify(beforeScenarioNotes);
    }""")
    assert matrix, 'Theme matrix or product boundary check failed'
    assert sha256(matrix.encode()).hexdigest() == R2_THEME_MATRIX_SHA256, (
        'Theme content changed outside the authorized scenario note'
    )


def select_question(page, scene=None):
    if scene:
        page.click(f'[data-subtopic="{scene}"]')
    else:
        page.locator('.subtopic-card').first.click()
    page.locator('.question-item input').first.check()


def check_workflows(page):
    first_card = page.locator('.subtopic-card').first
    first_card.focus()
    page.keyboard.press('Enter')
    assert first_card.get_attribute('aria-pressed') == 'true'
    page.locator('.question-item input').first.check()
    page.fill(DATA, RAW)
    page.click(GENERATE)
    assert page.input_value('#resultPrompt').endswith('【星盘数据】\n' + RAW + '\n')
    assert page.locator(RESULT + ' .close-btn').evaluate('(el) => el === document.activeElement')
    page.keyboard.press('Shift+Tab')
    assert page.locator(RESULT + ' .btn-danger').evaluate('(el) => el === document.activeElement')
    page.keyboard.press('Escape')
    assert page.locator(GENERATE).evaluate('(el) => el === document.activeElement')
    assert not page.locator(RESULT).is_visible()

    page.locator('.subtopic-card').nth(1).click()
    assert page.input_value(DATA) == RAW
    assert page.locator('#questionGrid input:checked').count() == 0
    assert not page.locator('#step4').is_visible()
    select_question(page, 'synastry')
    assert page.input_value(DATA) == ''
    page.fill(DATA, 'A + B')
    page.click(GENERATE)
    assert 'A + B' in page.input_value('#resultPrompt')
    assert RAW not in page.input_value('#resultPrompt')
    page.keyboard.press('Escape')
    page.click('[data-topic=career]')
    select_question(page)
    assert page.locator(DATA).is_visible() and page.input_value(DATA) == RAW
    assert 'D10' in page.inner_text('#planDataTags')
    page.click('[data-topic=love]')
    select_question(page, 'synastry')
    assert page.input_value(DATA) == 'A + B'

    page.click('[data-tab=divisional]')
    cards = page.locator('.divisional-card')
    assert cards.count() == 10
    for i in range(cards.count()):
        cards.nth(i).click()
        assert page.input_value(DIV_DATA) == ''
        assert page.locator(DIV_COPY).is_disabled()
        page.click('#generateDivisionalButton')
        assert '请在此处粘贴' in page.input_value('#divisionalPromptOutput')
        draft = f'{i} ' + RAW
        page.fill(DIV_DATA, draft)
        assert page.locator(DIV_COPY).is_disabled()
        assert '重新生成' in page.inner_text('#divisionalStatus')
        page.click('#generateDivisionalButton')
        output = page.input_value('#divisionalPromptOutput')
        assert output.endswith('【星盘数据】\n' + draft + '\n\n')
        page.click(DIV_COPY)
        assert page.evaluate('navigator.clipboard.readText()') == output

    cards.first.click()
    assert page.input_value(DIV_DATA) == '0 ' + RAW
    assert not page.locator('#divisionalResult').is_visible()
    page.click('[data-tab=thematic]')
    assert page.input_value(DATA) == 'A + B'
    page.click('[data-tab=divisional]')
    assert page.input_value(DIV_DATA) == '0 ' + RAW
    page.reload()
    assert page.input_value(DATA) == ''
    page.click(HISTORY_BUTTON)
    assert page.locator('.history-item').count() == 2
    page.locator('.history-open').last.click()
    assert '单身脱单' in page.inner_text('#resultSub')
    assert page.input_value('#resultPrompt').endswith(RAW + '\n')
    page.click('#glossaryToggle')
    assert page.locator('#glossaryInner .term').count() > 0
    page.click('[onclick="copyPrompt()"]')
    assert page.evaluate('navigator.clipboard.readText()') == page.input_value('#resultPrompt')
    for width in (1366, 390, 320):
        page.set_viewport_size({'width': width, 'height': 720})
        assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
        assert page.evaluate("""() => {
            const box = document.querySelector('#promptResultModal .modal-box');
            return box.clientWidth === box.scrollWidth;
        }""")
    page.keyboard.press('Escape')
    for tab in ('divisional', 'thematic'):
        page.click(f'[data-tab={tab}]')
        if tab == 'divisional':
            cards.first.click()
            assert page.input_value(DIV_DATA) == ''
            page.click('#generateDivisionalButton')
        else:
            select_question(page)
        for width in (1366, 390, 320):
            page.set_viewport_size({'width': width, 'height': 720})
            assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
    assert page.locator('.product-credit').inner_text() == 'Made by LiU'
    assert '星盘原文' in page.locator('.history-notice').inner_text()


def check_scenario_requirements(page):
    page.click('[data-tab=thematic]')
    page.click('[data-topic=health]')
    previous_notes = []
    for scene, phrase in (('surgery', '精确Gochara数据（行星度数）'),
                          ('constitution', '月亮代表体液平衡')):
        select_question(page, scene)
        note = page.inner_text('#planDataExplain').strip()
        assert phrase in note
        page.click(GENERATE)
        prompt = page.input_value('#resultPrompt')
        assert prompt.count('场景资料说明：' + note) == 1, f'D11 Missing or repeated UI note: {scene}'
        for previous in previous_notes:
            assert previous not in prompt
        previous_notes.append(note)
        page.keyboard.press('Escape')

    # No current scene lacks a note. Test absence and whitespace without changing files.
    assert page.evaluate("""() => {
        const scene = SCENARIO_CONFIG.health.subtopics.constitution;
        const note = scene.dataExplain;
        const current = buildDataRequirementsBlock('health', 'constitution');
        const expected = current.replace('场景资料说明：' + note + '\\n', '');
        try {
            delete scene.dataExplain;
            if (buildDataRequirementsBlock('health', 'constitution') !== expected) return false;
            scene.dataExplain = '   ';
            return buildDataRequirementsBlock('health', 'constitution') === expected;
        } finally {
            scene.dataExplain = note;
        }
    }""")


def check_invalid_divisional_copy(page):
    page.click('[data-tab=divisional]')
    page.locator('.divisional-card').first.click()
    output = page.locator(DIV_OUTPUT)
    page.fill(DIV_DATA, 'R3 original A')
    page.click(DIV_GENERATE)
    original = output.input_value()
    assert original.endswith('【星盘数据】\nR3 original A\n\n')

    page.fill(DIV_DATA, 'R3 updated B')
    page.evaluate("navigator.clipboard.writeText('R3 clipboard sentinel')")
    # Attempt the R2 keyboard path even if the invalid output has become hidden.
    page.locator(DIV_GENERATE).focus()
    output.evaluate('(element) => element.focus()')
    page.keyboard.press('Control+a')
    page.keyboard.press('Control+c')
    assert page.evaluate('navigator.clipboard.readText()') != original, 'D05 Copied stale A'
    assert output.input_value() == ''
    assert not output.is_visible() and page.locator(DIV_COPY).is_disabled()
    assert '重新生成' in page.inner_text('#divisionalStatus')

    template = page.evaluate("""() => {
        const chart = DIVISIONAL_PROMPTS[selectedDivisional];
        const template = chart.prompt;
        Object.defineProperty(chart, 'prompt', {
            configurable: true,
            get() { throw new Error('R3 simulated template failure'); }
        });
        return template;
    }""")
    page.click(DIV_GENERATE)
    assert '无法生成' in page.locator('#divisionalStatus').inner_text()
    assert page.locator('#divisionalStatus').is_visible()
    assert output.input_value() == '' and page.locator(DIV_COPY).is_disabled()
    assert not output.is_visible()

    page.evaluate("""(template) => {
        Object.defineProperty(DIVISIONAL_PROMPTS[selectedDivisional], 'prompt', {
            configurable: true, writable: true, value: template
        });
    }""", template)
    page.click(DIV_GENERATE)
    updated = output.input_value()
    assert updated.endswith('【星盘数据】\nR3 updated B\n\n') and output.is_visible()
    assert page.locator(DIV_COPY).is_enabled()
    page.click(DIV_COPY)
    assert page.evaluate('navigator.clipboard.readText()') == updated
    page.evaluate("navigator.clipboard.writeText('R3 clipboard sentinel')")
    output.focus()
    page.keyboard.press('Control+a')
    page.keyboard.press('Control+c')
    page.wait_for_function(
        'async (expected) => (await navigator.clipboard.readText()) === expected', arg=updated
    )


def check_storage_and_copy(page):
    # Old schema with inert mark-up and an event-attribute-shaped string.
    marker = '<b onclick="R1_TEXT_ONLY">sample</b>'
    old = {'id': 42, 'time': '2025/1/1', 'topic': marker, 'subtopic': '旧版',
           'content': marker, 'preview': marker, 'questions': [marker]}
    page.evaluate('(entry) => localStorage.setItem("promptHistory", JSON.stringify([entry]))', old)
    page.click(HISTORY_BUTTON)
    assert marker in page.inner_text('#promptHistoryList')
    assert page.locator('#promptHistoryList b, #promptHistoryList [onclick]').count() == 0
    page.click('.history-open')
    assert page.input_value('#resultPrompt') == marker
    assert not page.locator('#glossaryToggle').is_visible()
    assert '旧版' in page.inner_text('#resultSub')

    page.evaluate("""() => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
        document.execCommand = () => true;
    }""")
    page.click('[onclick="copyPrompt()"]')
    assert '已复制' in page.inner_text('#toast')
    page.evaluate("""() => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true, value: {writeText: () => Promise.reject(new Error('test'))}
        });
        document.execCommand = () => false;
    }""")
    page.click('[onclick="copyPrompt()"]')
    assert '手动复制' in page.inner_text('#toast')
    assert page.locator('#resultPrompt').evaluate('(el) => el.selectionEnd === el.value.length')
    page.keyboard.press('Escape')

    page.click(HISTORY_BUTTON)
    page.click('.history-item .del')
    assert page.locator('.history-item').count() == 0
    page.keyboard.press('Escape')
    select_question(page)
    for damage in ('broken JSON', '{}', '[{"id":42}]'):
        page.evaluate('(raw) => localStorage.setItem("promptHistory", raw)', damage)
        page.click(GENERATE)
        assert page.locator(RESULT).is_visible()
        assert '保存失败' in page.inner_text('#toast')
        assert page.evaluate('localStorage.promptHistory') == damage
        page.keyboard.press('Escape')

    old_records = [{**old, 'id': i, 'content': f'old {i}'} for i in range(50)]
    page.evaluate('(items) => localStorage.setItem("promptHistory", JSON.stringify(items))', old_records)
    for _ in range(2):
        page.click(GENERATE)
        page.keyboard.press('Escape')
    assert page.evaluate("""() => {
        const items = JSON.parse(localStorage.promptHistory);
        return items.length === 50 && items[0].glossary && items[49].id === 48;
    }""")
    page.click(HISTORY_BUTTON)
    page.once('dialog', lambda dialog: dialog.accept())
    page.click('[onclick="clearAllPromptHistory()"]')
    assert page.evaluate('localStorage.getItem("promptHistory")') is None
    page.keyboard.press('Escape')

    for property_name, error in (('setItem', 'QuotaExceededError'), ('getItem', 'SecurityError')):
        page.evaluate("""([method, name]) => {
            window.restoreStorage = Storage.prototype[method];
            Storage.prototype[method] = () => { throw new DOMException('test', name); };
        }""", [property_name, error])
        page.click(GENERATE)
        assert page.locator(RESULT).is_visible()
        assert '保存失败' in page.inner_text('#toast')
        page.keyboard.press('Escape')
        page.evaluate('(method) => { Storage.prototype[method] = window.restoreStorage; }', property_name)


def main():
    executable = os.environ.get('JHORA_TEST_CHROMIUM') or shutil.which('chromium')
    handler = partial(StaticHandler, directory=ROOT.parent)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as playwright:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}/{ROOT.name}/'
        browser = playwright.chromium.launch(executable_path=executable)
        context = browser.new_context(permissions=['clipboard-read', 'clipboard-write'])
        page = context.new_page()
        page.set_default_timeout(3000)
        errors, responses = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('response', lambda response: responses.append(response.status))
        page.goto(url)
        assert len(responses) >= 21 and all(status == 200 for status in responses)
        check_matrix(page)
        print('PASS 30 scenes, 174 single choices, required/optional and sensitive-topic boundaries')
        check_workflows(page)
        print('PASS theme and 10 divisions, clipboard, keyboard, layout and input isolation')
        check_storage_and_copy(page)
        print('PASS history compatibility, text rendering, capacity, failures and copy fallback')
        targeted_context = browser.new_context(permissions=['clipboard-read', 'clipboard-write'])
        targeted = targeted_context.new_page()
        targeted.set_default_timeout(3000)
        targeted.on('pageerror', lambda error: errors.append(str(error)))
        targeted.goto(url)
        check_scenario_requirements(targeted)
        check_invalid_divisional_copy(targeted)
        targeted_context.close()
        print('PASS D05 native copy, failure and recovery, D11 scenario notes and R2 prompt fidelity')
        for script in ('prompt-blocks/role.js', 'config/love.js', 'app.js'):
            failing = context.new_page()
            failing.on('pageerror', lambda error: errors.append(str(error)))
            failing.route(f'**/js/{script}', lambda route: route.abort())
            failing.goto(url)
            assert failing.locator('#startupError').is_visible()
            assert failing.locator('#appContent').evaluate('(el) => el.inert')
            failing.close()
        assert not errors, errors
        print('PASS script/config failure handling, subpath resources and no uncaught errors')
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
