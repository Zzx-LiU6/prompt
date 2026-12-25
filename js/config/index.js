// ================================================================
// index.js — 所有配置的统一入口
// ================================================================

// 注意：CELESTIAL_LIBRARY 在 common.js 中定义
// 所有主题配置在各自文件中定义

// 合并所有场景配置
const SCENARIO_CONFIG = [
    typeof LOVE_CONFIG, typeof CAREER_CONFIG, typeof WEALTH_CONFIG,
    typeof HEALTH_CONFIG, typeof STUDY_CONFIG, typeof DASHA_CONFIG
].every(type => type === 'object') ? {
    love: LOVE_CONFIG,
    career: CAREER_CONFIG,
    wealth: WEALTH_CONFIG,
    health: HEALTH_CONFIG,
    study: STUDY_CONFIG,
    dasha: DASHA_CONFIG,
} : null;