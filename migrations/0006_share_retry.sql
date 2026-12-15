-- The random code of the button that opened a guest link, so a second tap on
-- that same button moments later shows the page instead of "already used".
ALTER TABLE shares ADD COLUMN open_nonce TEXT;
