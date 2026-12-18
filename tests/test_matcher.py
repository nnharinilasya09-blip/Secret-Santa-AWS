
import pytest 

from backend.santa_matcher import (
    generate_secret_santa,
    MatchingError
)


def test_valid_secret_santa_assignments():
    participants = [
        {"participant_id": "A", "exclusions": ["B"]},
        {"participant_id": "B", "exclusions": []},
        {"participant_id": "C", "exclusions": []},
        {"participant_id": "D", "exclusions": ["C"]}
    ]

    result = generate_secret_santa(participants)

    assert len(result) == 4
    assert len(set(result.values())) == 4

    for giver, recipient in result.items():
        assert giver != recipient

        participant = next(
            p for p in participants
            if p["participant_id"] == giver
        )

        assert recipient not in participant["exclusions"]


def test_every_participant_gives_and_receives_once():
    participants = [
        {"participant_id": "A", "exclusions": []},
        {"participant_id": "B", "exclusions": []},
        {"participant_id": "C", "exclusions": []}
    ]

    result = generate_secret_santa(participants)

    assert set(result.keys()) == {"A", "B", "C"}
    assert set(result.values()) == {"A", "B", "C"}


def test_minimum_three_participants():
    participants = [
        {"participant_id": "A", "exclusions": []},
        {"participant_id": "B", "exclusions": []}
    ]

    with pytest.raises(MatchingError):
        generate_secret_santa(participants)


def test_impossible_exclusions():
    participants = [
        {"participant_id": "A", "exclusions": ["B", "C"]},
        {"participant_id": "B", "exclusions": ["A", "C"]},
        {"participant_id": "C", "exclusions": ["A", "B"]}
    ]

    with pytest.raises(MatchingError):
        generate_secret_santa(participants)


def test_duplicate_participant_ids():
    participants = [
        {"participant_id": "A", "exclusions": []},
        {"participant_id": "A", "exclusions": []},
        {"participant_id": "B", "exclusions": []}
    ]

    with pytest.raises(MatchingError):
        generate_secret_santa(participants)
