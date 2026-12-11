# Spec Delta

## Purpose

Defines the life rules of the aquarium's fish: identity, hunger, feeding, growth, pearl earnings, adoption, and how the tank persists between sessions. These rules are independent of how the tank is drawn or which editor controls invoke them.

## ADDED Requirements

### Requirement: Starter aquarium

On first run, the extension SHALL create a starter aquarium with exactly two fish and a pearl balance sufficient to adopt one additional fish. Every starter fish SHALL have a valid species, color variant, and unique name.

#### Scenario: First launch without saved state

- **WHEN** the extension starts and no valid saved aquarium exists
- **THEN** a starter aquarium is created with two fish, a starter pearl balance, and no error state

#### Scenario: Launch with saved state

- **WHEN** the extension starts and a valid saved aquarium exists
- **THEN** the saved aquarium is restored instead of creating a starter tank

### Requirement: Fish identity

Each fish SHALL have a name that is unique among the fish currently in the tank, a species from the available species list, and a palette variant. A fish's name, species, and variant SHALL remain stable for its lifetime.

#### Scenario: Adding a fish

- **WHEN** a new fish is added to the tank
- **THEN** it receives a species, a palette variant, and a name not used by any other current fish

### Requirement: Hunger changes over time

Fish hunger SHALL decrease as real time passes, including time while the aquarium is closed. Hunger SHALL be clamped between 0 and 100. Reaching zero hunger SHALL NOT kill a fish.

#### Scenario: Time passes while the tank is open

- **WHEN** simulation time advances
- **THEN** each fish's hunger decreases and never falls below zero

#### Scenario: A fish reaches zero hunger

- **WHEN** a fish's hunger reaches zero
- **THEN** the fish remains alive and can be restored to a better state by feeding

### Requirement: Feeding restores hunger and growth

When a fish consumes a food item, its hunger SHALL increase up to the maximum and its growth progress SHALL increase. A fish at maximum hunger SHALL ignore further food and SHALL NOT gain growth from it.

#### Scenario: Hungry fish eats food

- **WHEN** a fish below maximum hunger consumes a food item
- **THEN** its hunger increases and its growth progress increases

#### Scenario: Full fish ignores food

- **WHEN** a fish is at maximum hunger
- **THEN** it does not consume the food and its hunger and growth do not change

### Requirement: Fish grow through stages

Fish SHALL progress through fry, juvenile, and adult stages based on accumulated growth. Crossing a stage threshold SHALL change the fish's stage label and its rendered size. Growth progress SHALL never decrease.

#### Scenario: Crossing a stage threshold

- **WHEN** a fish's growth reaches the next stage threshold
- **THEN** the fish is presented in the new stage and becomes visually larger

#### Scenario: Adult fish keeps feeding

- **WHEN** an adult fish at maximum growth consumes food
- **THEN** its growth stays at the maximum instead of resetting or overflowing

### Requirement: Hungry condition

A fish SHALL be considered hungry when its hunger is below a defined threshold, and SHALL stop being hungry once feeding raises its hunger above that threshold. A hungry fish SHALL move with reduced energy.

#### Scenario: Fish becomes hungry

- **WHEN** a fish's hunger falls below the hungry threshold
- **THEN** the fish is marked hungry and swims more slowly

#### Scenario: Hungry fish is fed

- **WHEN** a hungry fish eats enough food to rise above the hungry threshold
- **THEN** it is no longer marked hungry and resumes normal movement

### Requirement: Adult fish produce pearls

Adult fish with hunger above the pearl threshold SHALL generate one pearl per defined pearl interval. Pearls SHALL accumulate in the tank's balance. Fry and juveniles SHALL NOT generate pearls.

#### Scenario: Content adult produces a pearl

- **WHEN** an adult fish with hunger above the pearl threshold completes a pearl interval
- **THEN** the tank's pearl balance increases by one

#### Scenario: Hungry adult produces no pearls

- **WHEN** an adult fish's hunger is below the pearl threshold
- **THEN** no pearls are generated for that fish until it is fed

#### Scenario: Juvenile produces no pearls

- **WHEN** a juvenile or fry remains well fed for a pearl interval
- **THEN** no pearls are generated

### Requirement: Offline progression

When the aquarium is reopened after being closed, elapsed real time SHALL apply bounded hunger decay and a capped pearl gain. Offline time SHALL NOT kill fish or reduce growth.

#### Scenario: Returning after a long absence

- **WHEN** the aquarium is reopened after a long absence
- **THEN** fish hunger is lower but nonzero-safe, growth is unchanged, and any offline pearl gain is capped

### Requirement: Fish adoption

A user SHALL be able to adopt a fish by spending pearls when the tank is below its maximum capacity. The pearl cost SHALL increase as more fish are adopted. An adoption attempt SHALL be rejected without deducting pearls when the tank is full or the balance is insufficient.

#### Scenario: Successful adoption

- **WHEN** the tank has free capacity and the balance covers the adoption cost
- **THEN** the cost is deducted, a new fish is added, and the tank population increases by one

#### Scenario: Tank is full

- **WHEN** the tank already holds the maximum number of fish
- **THEN** adoption is unavailable and no pearls are deducted

#### Scenario: Insufficient pearls

- **WHEN** the balance is below the current adoption cost
- **THEN** no fish is added and the balance is unchanged

### Requirement: Tank persistence

The aquarium state SHALL persist across VS Code restarts, including fish identities, hunger, growth, pearl balance, and onboarding state. If saved data cannot be read or validated, the extension SHALL recover with a fresh starter tank instead of failing to open.

#### Scenario: Reopening VS Code

- **WHEN** VS Code restarts and the aquarium is reopened
- **THEN** the same fish, stages, hunger values, pearls, and onboarding state are restored

#### Scenario: Corrupt saved state

- **WHEN** persisted aquarium data is malformed or unsupported
- **THEN** the aquarium recovers with a fresh starter tank and the view remains usable

### Requirement: Tank reset

The user SHALL be able to reset the aquarium to a fresh starter tank. Reset SHALL be confirmed before data is discarded, and canceling the confirmation SHALL leave the tank unchanged.

#### Scenario: Confirmed reset

- **WHEN** the user confirms a tank reset
- **THEN** fish, pearls, and progression are replaced by a new starter aquarium

#### Scenario: Canceled reset

- **WHEN** the user dismisses the reset confirmation
- **THEN** the existing fish, pearls, and progression remain unchanged
