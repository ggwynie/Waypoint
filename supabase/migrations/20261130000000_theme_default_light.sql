-- Light is the product's default theme; existing rows keep the theme people already chose.
alter table app.profiles alter column theme set default 'light'::app.theme;
