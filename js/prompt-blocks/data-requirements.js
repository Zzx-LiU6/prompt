// Build the same required/optional checklist shown in the scenario preview.
function buildDataRequirementsBlock(topicKey, scenarioKey) {
    const { required, optional, explanation } = getDataTagsWithDetails(topicKey, scenarioKey);
    let text = '【数据要求】\n';
    for (const [heading, items] of [['必选数据', required], ['可选数据', optional]]) {
        if (!items.length) continue;
        text += heading + '：\n';
        for (const { label, desc, benefit } of items) {
            text += '- ' + label + (desc ? '（' + desc + '）' : '') + (benefit ? ' — ' + benefit : '') + '\n';
        }
    }
    if (explanation) text += '场景资料说明：' + explanation + '\n';
    text += '- 缺少必选数据时，说明缺少哪些资料、哪些分析无法可靠完成，仅分析有充分依据的部分。\n';
    text += '- 缺少可选数据时可继续分析，并说明受影响的结论及局限。\n';
    text += '- 只使用用户实际提供的星盘信息，不得自行编造、推算或补全缺失数据。数据不足规则优先于全局扫描、评分及完整输出等要求。\n\n';
    return text;
}
