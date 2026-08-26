import { useState } from 'react';
import '../golf/css/Golf.css';
import './css/FiveCrowns.css';

const DIFFICULTY_DESC = {
  easy: 'Makes mistakes. Good for beginners.',
  medium: 'Plays smart most of the time.',
  hard: 'Near-optimal. Good luck.',
};

export default function FiveCrownsSetupScreen({ onStart, onBack }) {
  const [numAI, setNumAI] = useState(1);
  const [difficulty, setDifficulty] = useState('medium');
  const [manualGrouping, setManualGrouping] = useState(false);
  const [gameMode, setGameMode] = useState('classic');

  return (
    <div className="golf-container fc-scope">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Five Crowns vs AI</h2>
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
          <span className="golf-difficulty-desc">{numAI + 1} players total</span>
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
          <label>Hand Grouping</label>
          <div className="golf-option-row">
            <button
              className={`golf-option-btn${!manualGrouping ? ' selected' : ''}`}
              onClick={() => setManualGrouping(false)}
            >
              Auto
            </button>
            <button
              className={`golf-option-btn${manualGrouping ? ' selected' : ''}`}
              onClick={() => setManualGrouping(true)}
            >
              Manual
            </button>
          </div>
          <span className="golf-difficulty-desc">
            {manualGrouping
              ? 'Drag your cards to arrange your own groups and add dividers.'
              : 'Your hand is grouped into runs and books for you.'}
          </span>
        </div>

        <div className="golf-setup-group">
          <label>Game Length</label>
          <div className="golf-option-row">
            <button
              className={`golf-option-btn${gameMode === 'classic' ? ' selected' : ''}`}
              onClick={() => setGameMode('classic')}
            >
              Classic
            </button>
            <button
              className={`golf-option-btn${gameMode === 'speed' ? ' selected' : ''}`}
              onClick={() => setGameMode('speed')}
            >
              Speed
            </button>
          </div>
          <span className="golf-difficulty-desc">
            {gameMode === 'speed'
              ? '5 rounds — hands of 3, 6, 9, 11, 13 cards.'
              : '11 rounds — hands grow from 3 to 13 cards.'}
          </span>
        </div>

        <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 14, padding: '14px 16px', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.85rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.6 }}>
          <strong style={{ color: 'white' }}>Five Crowns</strong><br />
          {gameMode === 'speed'
            ? <>5 rounds · hand sizes 3, 6, 9, 11, 13<br /></>
            : <>11 rounds · cards per round grows from 3 to 13<br /></>}
          Wild rank changes each round · Lowest score wins.
        </div>

        <button className="golf-start-btn" onClick={() => onStart({ numAI, difficulty, manualGrouping, gameMode })}>
          Start Game
        </button>
      </div>
    </div>
  );
}
