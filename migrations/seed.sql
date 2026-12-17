INSERT INTO players (username, coins, high_score)
VALUES
    ('pro_gamer', 320, 5000),
    ('hero_01', 100, 450),
    ('pixel_knight', 250, 1800),
    ('shadow_mage', 75, 1800),
    ('rookie_99', 0, 120)
ON CONFLICT (username) DO NOTHING;

WITH v(username, item_code, quantity) AS (
    VALUES
        ('pro_gamer', 'legendary_sword', 1),
        ('pro_gamer', 'health_potion', 5),
        ('hero_01', 'health_potion', 2),
        ('pixel_knight', 'iron_shield', 1)
)
INSERT INTO player_inventory (player_id, item_code, quantity)
SELECT p.id, v.item_code, v.quantity
FROM v
JOIN players p ON p.username = v.username
ON CONFLICT (player_id, item_code) DO NOTHING;
