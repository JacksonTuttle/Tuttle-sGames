import JoinGamePage from '../../../components/JoinGamePage';
import './css/Golf.css';

export default function GolfJoinGame() {
  return <JoinGamePage roomCollection="golfRooms" gameRoute="/golf" title="Join Game" />;
}
