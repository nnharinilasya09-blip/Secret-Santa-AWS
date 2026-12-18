
"""
santa_matcher.py

Secret Santa assignment engine.

Uses randomized backtracking with the
Minimum Remaining Values (MRV) heuristic.
"""

import random


class MatchingError(ValueError):
    """Raised when a valid Secret Santa draw is impossible."""


def generate_secret_santa(participants, max_attempts=100):
    """
    Generate a valid Secret Santa assignment.

    Expected input:
    [
        {
            "participant_id": "p1",
            "exclusions": ["p2"]
        },
        {
            "participant_id": "p2",
            "exclusions": []
        }
    ]

    Returns:
        Dictionary mapping giver IDs to recipient IDs.

    Rules:
        - No participant receives themselves.
        - Everyone gives exactly one gift.
        - Everyone receives exactly one gift.
        - Exclusions are respected.
    """

    if not isinstance(participants, list):
        raise MatchingError("Participants must be a list.")

    if len(participants) < 3:
        raise MatchingError(
            "At least 3 participants are required."
        )

    participant_ids = []

    for participant in participants:
        if not isinstance(participant, dict):
            raise MatchingError("Invalid participant data.")

        participant_id = participant.get("participant_id")

        if not isinstance(participant_id, str) or not participant_id.strip():
            raise MatchingError("Invalid participant ID.")

        participant_ids.append(participant_id)

    if len(participant_ids) != len(set(participant_ids)):
        raise MatchingError("Duplicate participant IDs found.")

    participant_ids_set = set(participant_ids)

    exclusions = {}

    for participant in participants:
        giver = participant["participant_id"]
        excluded = participant.get("exclusions", [])

        if not isinstance(excluded, list):
            raise MatchingError("Exclusions must be a list.")

        if any(not isinstance(item, str) for item in excluded):
            raise MatchingError("Invalid exclusion ID.")

        if len(excluded) != len(set(excluded)):
            raise MatchingError("Duplicate exclusions found.")

        if giver in excluded:
            raise MatchingError("A participant cannot exclude themselves.")

        if not set(excluded).issubset(participant_ids_set):
            raise MatchingError(
                "An exclusion references an unknown participant."
            )

        exclusions[giver] = set(excluded)

    # Build possible recipients for each giver.
    possible_recipients = {}

    for giver in participant_ids:
        possible_recipients[giver] = [
            recipient
            for recipient in participant_ids
            if recipient != giver
            and recipient not in exclusions[giver]
        ]

        if not possible_recipients[giver]:
            raise MatchingError(
                f"No possible recipient for participant {giver}."
            )

    # Randomized backtracking with MRV.
    for _ in range(max_attempts):

        assignments = {}
        used_recipients = set()

        def backtrack():
            if len(assignments) == len(participant_ids):
                return True

            remaining_givers = [
                giver
                for giver in participant_ids
                if giver not in assignments
            ]

            # Select the giver with the fewest available recipients.
            candidates_by_giver = {}

            for giver in remaining_givers:
                candidates = [
                    recipient
                    for recipient in possible_recipients[giver]
                    if recipient not in used_recipients
                ]

                if not candidates:
                    return False

                random.shuffle(candidates)
                candidates_by_giver[giver] = candidates

            giver = min(
                remaining_givers,
                key=lambda person: len(
                    candidates_by_giver[person]
                )
            )

            for recipient in candidates_by_giver[giver]:

                assignments[giver] = recipient
                used_recipients.add(recipient)

                if backtrack():
                    return True

                del assignments[giver]
                used_recipients.remove(recipient)

            return False

        if backtrack():
            return assignments

    raise MatchingError(
        "A valid Secret Santa arrangement could not be found."
    )
