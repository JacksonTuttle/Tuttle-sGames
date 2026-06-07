import JoinGamePage from '../../../components/JoinGamePage';
import '../golf/css/Golf.css';
import './css/FiveCrowns.css';

export default function FiveCrownsJoinGame() {
  return (
    <JoinGamePage
      roomCollection="fivecrownRooms"
      gameRoute="/fivecrowns"
      title="Join Five Crowns"
      containerClassName="golf-container fc-scope"
    />
  );
}
