import { useState } from 'react';
import './css/Golf.css';

const DIFFICULTY_DESC = {
  easy: 'Makes mistakes. Good for beginners.',
  medium: 'Plays smart most of the time.',
  hard: 'Near-optimal. Good luck.',
};

export default function GolfSetupScreen({ onStart, onBack }) {
  const [numAI, setNumAI] = useState(1);
  const [difficulty, setDifficulty] = useState('medium');
  const [totalRounds, setTotalRounds] = useState(3);

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Play Against AI</h2>
      </div>

      <div className="golf-setup">
        <div className="golf-setup-group">
          <label>Number of AI Opponents</label>
          <div className="golf-option-row">
            {[1, 2, 3, 4, 5, 6, 7].map(n => (
              <button
                key={n}
                className={`golf-option-btn${numAI === n ? ' selected' : ''}`}
                onClick={() => setNumAI(n)}
              >
                {n} {n === 1 ? 'AI' : 'AIs'}
              </button>
            ))}
          </div>
          <span className="golf-difficulty-desc">
            {numAI + 1} players total at the table
          </span>
        </div>

        <div className="golf-setup-group">
          <label>Difficulty</label>
          <div className="golf-option-row">
            {['easy', 'medium', 'hard'].map(d => (
              <button
                key={d}
                className={`golf-option-btn golf-difficulty-${d}${difficulty === d ? ' selected' : ''}`}
                onClick={() => setDifficulty(d)}
              >
                {d.charAt(0).toUpperCase() + d.slice(1)}
              </button>
            ))}
          </div>
          <span className="golf-difficulty-desc">{DIFFICULTY_DESC[difficulty]}</span>
        </div>

        <div className="golf-setup-group">
          <label>Number of Rounds (Holes)</label>
          <div className="golf-option-row">
            {[3, 6, 9, 18].map(r => (
              <button
                key={r}
                className={`golf-option-btn${totalRounds === r ? ' selected' : ''}`}
                onClick={() => setTotalRounds(r)}
              >
                {r}
              </button>
            ))}
          </div>
          <span className="golf-difficulty-desc">
            {totalRounds === 9 ? 'Standard game' : totalRounds === 18 ? 'Full game' : totalRounds < 9 ? 'Quick game' : ''}
          </span>
        </div>

        <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 14, padding: '14px 16px', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.85rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.6 }}>
          <strong style={{ color: 'white' }}>Table</strong><br />
          You + {numAI} AI &nbsp;·&nbsp; {totalRounds} holes &nbsp;·&nbsp; 3 decks shuffled together<br />
          Lowest total score wins.
        </div>

        <button className="golf-start-btn" onClick={() => onStart({ numAI, difficulty, totalRounds })}>
          Start Game
        </button>
      </div>
    </div>
  );
}
