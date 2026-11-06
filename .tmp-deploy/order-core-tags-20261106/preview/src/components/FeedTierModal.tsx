/**
 * FeedTierModal - 喂价档位选择弹窗
 * 
 * 用户点击「发起喂价」后弹出此组件，选择喂价档位（5-3/7-5/10-7）
 * 显示每档的费用和喂价人数说明，选择后调用 requestFeedPublic
 * 
 * @param isOpen 是否显示弹窗
 * @param onClose 关闭回调
 * @param onConfirm 确认回调（tier: number）
 * @param loading 是否加载中
 * @param feedFees 各档位费用（从合约读取）
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FEED_TIER } from '../constants/orderStatus';

interface FeedTierModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (tier: number) => void;
    loading: boolean;
    /** 各档位费用（USDT），如 ['10', '15', '25'] */
    feedFees: string[];
}

/** 档位配置信息 */
const TIER_CONFIG = [
    {
        tier: FEED_TIER.TIER_5_3,
        label: 'BASIC',
        feeders: 5,
        effective: 3,
        description_zh: '5人喂价，取中间3个有效值',
        description_en: '5 feeders, median 3 values',
        color: '#00d4aa',
    },
    {
        tier: FEED_TIER.TIER_7_5,
        label: 'STANDARD',
        feeders: 7,
        effective: 5,
        description_zh: '7人喂价，取中间5个有效值',
        description_en: '7 feeders, median 5 values',
        color: '#0088ff',
    },
    {
        tier: FEED_TIER.TIER_10_7,
        label: 'PREMIUM',
        feeders: 10,
        effective: 7,
        description_zh: '10人喂价，取中间7个有效值',
        description_en: '10 feeders, median 7 values',
        color: '#ff6b00',
    },
];

export default function FeedTierModal({ isOpen, onClose, onConfirm, loading, feedFees }: FeedTierModalProps) {
    const { t, i18n } = useTranslation();
    const [selectedTier, setSelectedTier] = useState<number>(FEED_TIER.TIER_5_3);
    const isZh = i18n.language?.startsWith('zh');

    if (!isOpen) return null;

    return (
        <div className="feed-tier-overlay" onClick={onClose}>
            <div className="feed-tier-modal" onClick={e => e.stopPropagation()}>
                {/* Header */}
                <div className="feed-tier-header">
                    <h3>{t('portfolio.feed_tier_title', '选择喂价档位')}</h3>
                    <button className="feed-tier-close" onClick={onClose}>✕</button>
                </div>

                {/* Tier Cards */}
                <div className="feed-tier-cards">
                    {TIER_CONFIG.map((config, idx) => (
                        <div
                            key={config.tier}
                            className={`feed-tier-card ${selectedTier === config.tier ? 'selected' : ''}`}
                            onClick={() => setSelectedTier(config.tier)}
                            style={{ '--tier-accent': config.color } as React.CSSProperties}
                        >
                            <div className="tier-badge" style={{ background: config.color }}>
                                {config.label}
                            </div>
                            <div className="tier-feeders">
                                <span className="tier-feeders-num">{config.feeders}</span>
                                <span className="tier-feeders-label">
                                    {isZh ? '喂价员' : 'Feeders'}
                                </span>
                            </div>
                            <div className="tier-effective">
                                {isZh ? `取中间 ${config.effective} 个` : `Median ${config.effective}`}
                            </div>
                            <div className="tier-fee">
                                {feedFees[idx] ? `${feedFees[idx]} USDT` : '...'}
                            </div>
                            <div className="tier-desc">
                                {isZh ? config.description_zh : config.description_en}
                            </div>
                            {selectedTier === config.tier && (
                                <div className="tier-check">✓</div>
                            )}
                        </div>
                    ))}
                </div>

                {/* Actions */}
                <div className="feed-tier-actions">
                    <button className="feed-tier-cancel" onClick={onClose} disabled={loading}>
                        {t('common.cancel')}
                    </button>
                    <button
                        className="feed-tier-confirm"
                        onClick={() => onConfirm(selectedTier)}
                        disabled={loading}
                    >
                        {loading
                            ? (isZh ? '处理中...' : 'Processing...')
                            : (isZh ? '确认发起喂价' : 'Confirm Feed Request')
                        }
                    </button>
                </div>
            </div>
        </div>
    );
}
