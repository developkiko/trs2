'use client';

import { useEffect, useState } from 'react';
import { UNIT_NAMES, UNIT_LABELS } from '@trs/shared';
import { tr, useGameStore } from '@/lib/gameStore';
import { IconCoin } from './icons';

export default function BuyModal() {
  const lang = useGameStore((state) => state.lang);
  const engine = useGameStore((state) => state.engine);
  const assets = useGameStore((state) => state.assets);
  const buyModal = useGameStore((state) => state.buyModal);
  const buyUnit = useGameStore((state) => state.buyUnit);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (buyModal) {
      setSelected(0);
      setError('');
    }
  }, [buyModal]);

  if (!engine || !assets || !buyModal?.open) return null;

  const faction = engine.currentFaction;
  const gold = engine.gold[faction];
  const buyable = UNIT_NAMES
    .map((name, type) => ({ name, type, data: assets.unitData.get(name) }))
    .filter((entry) => entry.data && entry.type !== 10 && entry.type !== 11)
    .filter((entry) => entry.type !== 9 || !engine.units.some((unit) => unit.faction === faction && unit.type === 9));

  const entry = buyable[Math.min(selected, buyable.length - 1)];
  const cost = entry ? engine.getUnitCost(entry.type) : 0;
  const canAfford = cost <= gold;

  const confirm = () => {
    if (!entry) return;
    const ok = buyUnit(entry.type, buyModal.x, buyModal.y);
    if (!ok) {
      setError(lang === 'ru' ? 'Нельзя купить (нет места или лимит)' : 'Cannot buy (no space or cap)');
      return;
    }
    useGameStore.setState({ buyModal: null });
  };

  return (
    <div className="modalBackdrop" onClick={() => useGameStore.setState({ buyModal: null })}>
      <div className="panel buyPanel" onClick={(event) => event.stopPropagation()}>
        <h2 className="panelTitle">{tr(lang, 'buy')} · <IconCoin size={16} /> {gold}</h2>
        <div className="buyBody">
          <div className="buyList">
            {buyable.map((candidate, index) => {
              const candidateCost = engine.getUnitCost(candidate.type);
              const affordable = candidateCost <= gold;
              return (
                <button
                  key={candidate.name}
                  className={`buyRow${index === selected ? ' selected' : ''}${affordable ? '' : ' poor'}`}
                  onClick={() => { setSelected(index); setError(''); }}
                  onDoubleClick={affordable ? confirm : undefined}
                >
                  <span
                    className="buyIcon unit-idle-preview"
                    style={{ backgroundImage: `url(/assets/images/units/${['blue', 'red', 'green', 'black', 'yellow', 'violet'][faction]}.png)`, backgroundPositionX: `calc(${candidate.type} * var(--u) * -1)` }}
                  />
                  <span className="buyName">{UNIT_LABELS[lang][candidate.type]}</span>
                  <span className="buyCost"><IconCoin size={12} /> {candidateCost}</span>
                </button>
              );
            })}
          </div>
          {entry && (
            <div className="buyInfo">
              <div className="buyPreview">
                <span
                  className="unit-idle-preview buyPreviewIcon"
                  style={{ backgroundImage: `url(/assets/images/units/${['blue', 'red', 'green', 'black', 'yellow', 'violet'][faction]}.png)`, backgroundPositionX: `calc(${entry.type} * var(--u) * -1)` }}
                />
                <div>
                  <div className="buyInfoName">{UNIT_LABELS[lang][entry.type]}</div>
                  <div className="buyInfoCost"><IconCoin size={13} /> {cost}</div>
                </div>
              </div>
              <dl className="statGrid">
                <div><dt>{tr(lang, 'hp')}</dt><dd>{100}</dd></div>
                <div><dt>{tr(lang, 'attackMin')}</dt><dd>{entry.data!.attackMin}</dd></div>
                <div><dt>{tr(lang, 'attackMax')}</dt><dd>{entry.data!.attackMax}</dd></div>
                <div><dt>{tr(lang, 'defShort')}</dt><dd>{entry.data!.defence}</dd></div>
                <div><dt>{tr(lang, 'moveRange')}</dt><dd>{entry.data!.moveRange}</dd></div>
                <div><dt>{tr(lang, 'attackRange')}</dt><dd>{entry.data!.minAttackRange}-{entry.data!.maxAttackRange}</dd></div>
              </dl>
              {error && <div className="buyError">{error}</div>}
              <div className="buyControls">
                <button className="menuButton" disabled={!canAfford} onClick={confirm}>{tr(lang, 'buy')}</button>
                <button className="menuButton secondary" onClick={() => useGameStore.setState({ buyModal: null })}>{tr(lang, 'close')}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
