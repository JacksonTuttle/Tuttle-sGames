import JoinGamePage from '../../../components/JoinGamePage';
import '../golf/css/Golf.css';

export default function GrandPrixJoinGame() {
  return <JoinGamePage roomCollection="grandPrixRooms" gameRoute="/grand-prix" title="Join Grand Prix" />;
}
