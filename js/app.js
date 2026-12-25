// ================================================================
// app.js — UI 逻辑 + 状态管理
// ================================================================

// =============================================================
// 一、状态管理
// =============================================================
let currentTopic = 'love';
let currentSubtopic = null;
let selectedQuestions = [];
let currentTab = 'thematic';  // 'thematic' | 'divisional'
let selectedDivisional = null;
const thematicDrafts = { single: '', synastry: '' };
const divisionalDrafts = new Map();
let divisionalResultValid = false;
let modalTrigger = null;

function thematicDraftKey() {
    return currentTopic === 'love' && currentSubtopic === 'synastry' ? 'synastry' : 'single';
}

function showThematicDraft() {
    const key = thematicDraftKey();
    document.getElementById('userDataInput').value = thematicDrafts[key];
    document.getElementById('thematicDataLabel').textContent =
        key === 'synastry' ? '粘贴双方星盘数据（可选）' : '粘贴单人星盘数据（可选）';
}

// =============================================================
// 二、工具函数（Toast / Modal）
// =============================================================
function showToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2800);
}

function openModal(id) {
    const modal = document.getElementById(id);
    const previous = document.querySelector('.modal-overlay.open');
    if (!previous) modalTrigger = document.activeElement;
    if (previous && previous !== modal) previous.classList.remove('open');
    document.getElementById('appContent').inert = true;
    modal.classList.add('open');
    modal.querySelector('.close-btn').focus();
}

function closeModal(id) {
    document.getElementById(id).classList.remove('open');
    document.getElementById('appContent').inert = false;
    modalTrigger?.focus();
    modalTrigger = null;
}

function handleModalKeys(event) {
    const modal = document.querySelector('.modal-overlay.open');
    if (!modal) return;
    if (event.key === 'Escape') {
        event.preventDefault();
        closeModal(modal.id);
    } else if (event.key === 'Tab') {
        const controls = [...modal.querySelectorAll('button:not(:disabled), textarea, a[href]')]
            .filter(control => control.getClientRects().length);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }
}

function initializeApp() {
    // Config scripts are validated before any controls become available.
    if (typeof SCENARIO_CONFIG === 'undefined' || !SCENARIO_CONFIG || typeof CELESTIAL_LIBRARY === 'undefined' ||
        typeof DIVISIONAL_PROMPTS === 'undefined' || typeof renderPrompt !== 'function' ||
        typeof renderPromptFromBlocks !== 'function' || typeof getDataTagsWithDetails !== 'function' ||
        typeof getGlossary !== 'function' || typeof buildRoleBlock !== 'function' ||
        typeof buildDataRequirementsBlock !== 'function' || typeof buildUserNeedsBlock !== 'function' ||
        typeof buildAnalysisFrameworkBlock !== 'function' || typeof buildSynastryPhaseBlock !== 'function' ||
        typeof buildOutputFormatBlock !== 'function' || typeof buildDataPlaceholderBlock !== 'function') {
        return false;
    }

    document.querySelectorAll('.modal-overlay').forEach(el => {
        el.addEventListener('click', event => {
            if (event.target === el) closeModal(el.id);
        });
    });
    document.addEventListener('keydown', handleModalKeys);
    document.getElementById('userDataInput').addEventListener('input', event => {
        thematicDrafts[thematicDraftKey()] = event.target.value;
    });
    document.getElementById('divisionalDataInput').addEventListener('input', event => {
        divisionalDrafts.set(selectedDivisional, event.target.value);
        invalidateDivisionalResult('输入已修改，请重新生成后再复制。');
    });

    selectTopic('love');
    updatePromptHistoryBadge();
    renderDivisionalCards();
    return true;
}

function openTutorialModal() {
    openModal('tutorialModal');
}

function openAI(platform) {
    const urls = {
        chatgpt: 'https://chat.openai.com/',
        deepseek: 'https://chat.deepseek.com/',
        claude: 'https://claude.ai/',
        gemini: 'https://gemini.google.com/'
    };
    if (urls[platform]) {
        window.open(urls[platform], '_blank');
        showToast('🔗 已打开 ' + platform.charAt(0).toUpperCase() + platform.slice(1));
    }
}

function toggleGlossary() {
    const el = document.getElementById('glossaryContent');
    if (el) {
        el.hidden = !el.hidden;
        document.getElementById('glossaryToggle').setAttribute('aria-expanded', String(!el.hidden));
    }
}

// =============================================================
// 三、Tab 切换
// =============================================================
function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
    document.getElementById(`tab${tab.charAt(0).toUpperCase() + tab.slice(1)}`).classList.add('active');
    document.querySelectorAll('.tab-btn').forEach(button => {
        const active = button.dataset.tab === tab;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });
}

// =============================================================
// 三、UI 渲染函数
// =============================================================

function selectTopic(topicKey) {
    currentTopic = topicKey;
    currentSubtopic = null;
    selectedQuestions = [];

    document.querySelectorAll('.topic-card').forEach(card => {
        const active = card.dataset.topic === topicKey;
        card.classList.toggle('active', active);
        card.setAttribute('aria-pressed', String(active));
    });

    const step2 = document.getElementById('step2');
    if (step2) step2.style.display = 'block';

    const step3 = document.getElementById('step3');
    const step4 = document.getElementById('step4');
    if (step3) step3.style.display = 'none';
    if (step4) step4.style.display = 'none';

    showThematicDraft();
    renderSubtopics(topicKey);
}

function renderSubtopics(topicKey) {
    const config = SCENARIO_CONFIG[topicKey];
    const grid = document.getElementById('subtopicGrid');
    if (!grid) return;

    if (!config || !config.subtopics || Object.keys(config.subtopics).length === 0) {
        grid.innerHTML = `
            <div style="grid-column:1/-1;text-align:center;padding:40px 0;color:#5a6373;">
                ⚠️ 该主题的子场景正在建设中，请先选择其他主题。
            </div>
        `;
        return;
    }

    let html = '';
    const subtopics = config.subtopics;
    for (const [key, sub] of Object.entries(subtopics)) {
        html += `
            <button type="button" class="subtopic-card" data-subtopic="${key}" aria-pressed="false" onclick="selectSubtopic('${key}')">
                <span class="icon">${sub.icon || '📌'}</span>
                <span class="name">${sub.name}</span>
                <span class="desc">${sub.desc || ''}</span>
            </button>
        `;
    }
    grid.innerHTML = html;
}

function selectSubtopic(subKey) {
    currentSubtopic = subKey;
    selectedQuestions = [];

    document.querySelectorAll('.subtopic-card').forEach(card => {
        const active = card.dataset.subtopic === subKey;
        card.classList.toggle('active', active);
        card.setAttribute('aria-pressed', String(active));
    });

    const step3 = document.getElementById('step3');
    const step4 = document.getElementById('step4');

    if (step3) step3.style.display = 'block';
    if (step4) step4.style.display = 'none';
    showThematicDraft();

    renderQuestions();
}

function renderQuestions() {
    const config = SCENARIO_CONFIG[currentTopic];
    if (!config) return;

    const sub = config.subtopics[currentSubtopic];
    if (!sub) return;

    const grid = document.getElementById('questionGrid');
    if (!grid) return;

    let html = '';
    sub.questions.forEach(q => {
        html += `
            <label class="question-item">
                <input type="checkbox" value="${q.id}" onchange="updateSelection()" />
                <span class="q-label"><span class="q-id">${q.id}</span> ${q.label}</span>
            </label>
        `;
    });
    grid.innerHTML = html;

    selectedQuestions = [];
    const step4 = document.getElementById('step4');
    if (step4) step4.style.display = 'none';

    updatePlanPreview();
}

// =============================================================
// 八、分盘解读（新增板块）
// =============================================================

function renderDivisionalCards() {
    const grid = document.getElementById('divisionalGrid');
    if (!grid) return;

    let html = '';
    for (const [key, data] of Object.entries(DIVISIONAL_PROMPTS)) {
        html += `
            <button type="button" class="divisional-card" data-key="${key}" aria-pressed="false" onclick="selectDivisional('${key}')">
                <span class="icon">${data.icon}</span>
                <span class="name">${data.name}</span>
                <span class="desc">${data.desc}</span>
                <span class="badge">${data.enabled ? data.enabled.join(' · ') : '需数据'}</span>
            </button>
        `;
    }
    grid.innerHTML = html;
}

function selectDivisional(key) {
    if (!DIVISIONAL_PROMPTS[key] || key === selectedDivisional) return;
    selectedDivisional = key;

    document.querySelectorAll('.divisional-card').forEach(card => {
        const active = card.dataset.key === key;
        card.classList.toggle('active', active);
        card.setAttribute('aria-pressed', String(active));
    });

    const input = document.getElementById('divisionalDataInput');
    input.disabled = false;
    input.value = divisionalDrafts.get(key) ?? '';
    document.getElementById('generateDivisionalButton').disabled = false;
    invalidateDivisionalResult('点击「生成 Prompt」查看当前分盘的结果。');
}

function invalidateDivisionalResult(message) {
    divisionalResultValid = false;
    document.getElementById('copyDivisionalButton').disabled = true;
    document.getElementById('divisionalPromptOutput').value = '';
    document.getElementById('divisionalResult').style.display = 'none';
    document.getElementById('divisionalStatus').textContent = message;
}

function generateDivisionalPrompt() {
    if (!selectedDivisional) return;

    invalidateDivisionalResult('');
    try {
        const template = DIVISIONAL_PROMPTS[selectedDivisional]?.prompt;
        if (typeof template !== 'string' || !template.trim()) {
            throw new Error('Missing divisional prompt template');
        }
        const userData = document.getElementById('divisionalDataInput').value;
        const dataText = userData || '（请在此处粘贴您的标准化星盘文本）';
        document.getElementById('divisionalPromptOutput').value =
            template + '\n\n【星盘数据】\n' + dataText + (userData ? '\n\n' : '');
        document.getElementById('divisionalResult').style.display = 'block';
        document.getElementById('copyDivisionalButton').disabled = false;
        divisionalResultValid = true;
    } catch {
        invalidateDivisionalResult('⚠️ 无法生成当前分盘 Prompt，请重试。若问题持续，请重新加载页面。');
        return;
    }
    showToast('✅ Prompt 已更新');
}

function copyDivisionalPrompt() {
    if (!divisionalResultValid) return;
    copyFromTextarea('divisionalPromptOutput');
}

function updateSelection() {
    const checkboxes = document.querySelectorAll('#questionGrid input[type="checkbox"]');
    selectedQuestions = Array.from(checkboxes)
        .filter(cb => cb.checked)
        .map(cb => cb.value);

    updatePlanPreview();

    document.getElementById('step4').style.display = selectedQuestions.length ? 'block' : 'none';
}

function selectAllQuestions() {
    document.querySelectorAll('#questionGrid input[type="checkbox"]').forEach(cb => cb.checked = true);
    updateSelection();
}

function deselectAllQuestions() {
    document.querySelectorAll('#questionGrid input[type="checkbox"]').forEach(cb => cb.checked = false);
    updateSelection();
}

// =============================================================
// 四、方案看板（实时预览）
// =============================================================
function updatePlanPreview() {
    const config = SCENARIO_CONFIG[currentTopic];
    if (!config) return;

    const sub = config.subtopics[currentSubtopic];
    if (!sub) {
        document.getElementById('planDataTags').innerHTML = '<span style="color:#5a6373;">请选择子场景</span>';
        document.getElementById('planDataExplain').textContent = '';
        document.getElementById('planSelectedQuestions').innerHTML = '';
        return;
    }

    const details = getDataTagsWithDetails(currentTopic, currentSubtopic);

    const tags = document.getElementById('planDataTags');
    tags.replaceChildren();
    for (const [items, required] of [[details.required, true], [details.optional, false]]) {
        for (const item of items) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = required ? 'tag-required clickable' : 'tag-optional clickable';
            button.textContent = (required ? '✅ ' : '➕ ') + item.label;
            const description = [item.desc, required ? '' : item.benefit].filter(Boolean).join('。');
            button.addEventListener('click', () => showToast(item.label + '：' + description));
            tags.append(button);
        }
    }
    if (!tags.childElementCount) tags.textContent = '基础数据已包含';

    document.getElementById('planDataExplain').textContent = details.explanation || '💡 请根据清单准备数据。';

    const questions = sub.questions.filter(q => selectedQuestions.includes(q.id));
    if (questions.length === 0) {
        document.getElementById('planSelectedQuestions').innerHTML =
            '<li style="color:#5a6373;">请在上方勾选你关心的问题</li>';
    } else {
        document.getElementById('planSelectedQuestions').innerHTML = questions.map(q =>
            `<li><span class="q-id">${q.id}</span> ${q.label}</li>`
        ).join('');
    }
}

// =============================================================
// 五、生成 Prompt
// =============================================================
function generatePrompt() {
    if (selectedQuestions.length === 0) {
        showToast('⚠️ 请至少勾选一个问题');
        return;
    }

    const config = SCENARIO_CONFIG[currentTopic];
    if (!config) { showToast('⚠️ 主题配置缺失'); return; }

    const sub = config.subtopics[currentSubtopic];
    if (!sub) { showToast('⚠️ 请选择子场景'); return; }

    const userData = document.getElementById('userDataInput').value;
    const prompt = renderPrompt(currentTopic, currentSubtopic, selectedQuestions, userData);
    if (!prompt) {
        showToast('⚠️ 生成失败，请重试');
        return;
    }

    const record = {
        content: prompt,
        topic: config.name,
        subtopic: sub.name,
        questions: sub.questions.filter(q => selectedQuestions.includes(q.id)).map(q => q.label),
        glossary: getGlossary(currentTopic, currentSubtopic)
    };
    showPromptResult(record);
    showToast(savePromptHistory(record)
        ? '✅ 专属提问话术已生成'
        : '⚠️ 话术已生成，但历史记录保存失败。你仍可复制结果。');
}

function showPromptResult(record) {
    document.getElementById('resultPrompt').value = record.content;
    document.getElementById('resultSub').textContent =
        `主题：${record.topic} ｜ 场景：${record.subtopic} ｜ 已选 ${record.questions.length} 个问题`;

    const glossary = document.getElementById('glossaryInner');
    glossary.replaceChildren();
    if (Array.isArray(record.glossary)) {
        for (const { term, def } of record.glossary) {
            const item = textElement('div', 'glossary-item', '');
            item.append(textElement('span', 'term', term), textElement('span', 'def', def));
            glossary.append(item);
        }
        if (!glossary.childElementCount) glossary.textContent = '暂无术语解释';
    }
    const toggle = document.getElementById('glossaryToggle');
    toggle.hidden = !Array.isArray(record.glossary);
    toggle.setAttribute('aria-expanded', 'false');
    document.getElementById('glossaryContent').hidden = true;
    openModal('promptResultModal');
}

// 六、复制 Prompt
// =============================================================
function copyPrompt() {
    copyFromTextarea('resultPrompt');
}

async function copyFromTextarea(id) {
    const textarea = document.getElementById(id);
    const value = textarea.value;
    if (!value) {
        showToast('⚠️ 没有内容可复制');
        return;
    }

    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(value);
            showToast('📝 Prompt 已复制');
            return;
        }
    } catch {
        // Try the selection-based copy below.
    }

    // An asynchronous clipboard rejection may arrive after the draft changed.
    if (textarea.value !== value || !textarea.getClientRects().length ||
        (id === 'divisionalPromptOutput' && !divisionalResultValid)) return;

    textarea.focus();
    textarea.select();
    let copied = false;
    try {
        copied = document.execCommand('copy');
    } catch {
        // Leave the text selected for manual copy.
    }
    showToast(copied ? '📝 Prompt 已复制' : '⚠️ 复制失败，请手动复制已选中的文本');
}

// 七、Prompt 历史记录
// =============================================================

const HISTORY_KEY = 'promptHistory';
const HISTORY_LIMIT = 50;

function isHistoryRecord(item) {
    return item && Number.isSafeInteger(item.id) &&
        ['time', 'topic', 'subtopic', 'content', 'preview'].every(key => typeof item[key] === 'string') &&
        Array.isArray(item.questions) && item.questions.every(question => typeof question === 'string');
}

function readPromptHistory() {
    try {
        const raw = localStorage.getItem(HISTORY_KEY);
        const history = raw === null ? [] : JSON.parse(raw);
        if (!Array.isArray(history) || !history.every(isHistoryRecord)) return null;
        return history;
    } catch {
        return null;
    }
}

function writePromptHistory(history) {
    try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
        return true;
    } catch {
        return false;
    }
}

function savePromptHistory(record) {
    const history = readPromptHistory();
    if (history === null) return false;
    if (history.some(item => item.content === record.content)) return true;

    let id = Date.now();
    while (history.some(item => item.id === id)) id++;
    const entry = {
        ...record,
        id,
        time: new Date().toLocaleString('zh-CN', { hour12: false }),
        preview: record.content.replace(/\n/g, ' ').slice(0, 80) + (record.content.length > 80 ? '…' : '')
    };
    if (!writePromptHistory([entry, ...history].slice(0, HISTORY_LIMIT))) return false;
    updatePromptHistoryBadge();
    return true;
}

function updatePromptHistoryBadge() {
    const history = readPromptHistory();
    document.getElementById('promptHistoryBadge').textContent = history?.length ? `(${history.length})` : '';
}

function textElement(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value;
    return element;
}

function openPromptHistoryModal() {
    const history = readPromptHistory();
    const list = document.getElementById('promptHistoryList');
    list.replaceChildren();
    if (history === null) {
        list.append(textElement('p', 'history-empty', '无法读取历史记录。原记录未被覆盖，可继续生成和复制。'));
    } else if (history.length === 0) {
        list.append(textElement('p', 'history-empty', '暂无历史记录。生成主题 Prompt 后会自动保存。'));
    } else {
        for (const item of history) {
            const row = textElement('div', 'history-item', '');
            const open = textElement('button', 'history-open', '');
            open.type = 'button';
            open.append(
                textElement('span', 'time', item.time),
                textElement('span', 'history-summary', `${item.topic} → ${item.subtopic} ｜ 问题：${item.questions.join('、') || '无具体问题'}`),
                textElement('span', 'preview', item.preview)
            );
            open.addEventListener('click', () => loadPromptHistory(item));
            const remove = textElement('button', 'del', '✕');
            remove.type = 'button';
            remove.setAttribute('aria-label', `删除历史记录：${item.topic}，${item.subtopic}`);
            remove.addEventListener('click', () => deletePromptHistory(item));
            row.append(open, remove);
            list.append(row);
        }
    }
    openModal('promptHistoryModal');
}

function loadPromptHistory(entry) {
    const glossary = Array.isArray(entry.glossary) && entry.glossary.every(item =>
        item && typeof item.term === 'string' && typeof item.def === 'string')
        ? entry.glossary : null;
    showPromptResult({ ...entry, glossary });
    showToast('✅ 已恢复历史 Prompt，可直接复制');
}

function deletePromptHistory(entry) {
    const history = readPromptHistory();
    if (!history || !writePromptHistory(history.filter(item =>
        item.id !== entry.id || item.content !== entry.content || item.time !== entry.time))) {
        showToast('⚠️ 无法删除历史记录');
        return;
    }
    updatePromptHistoryBadge();
    openPromptHistoryModal();
    showToast('🗑 已删除');
}

function clearAllPromptHistory() {
    if (!confirm('确定要清空所有 Prompt 历史记录吗？')) return;
    try {
        localStorage.removeItem(HISTORY_KEY);
    } catch {
        showToast('⚠️ 无法清空历史记录');
        return;
    }
    updatePromptHistoryBadge();
    openPromptHistoryModal();
    showToast('🗑 已清空全部历史');
}
