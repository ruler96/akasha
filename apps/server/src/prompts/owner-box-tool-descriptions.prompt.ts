export const CREATE_BOX_DESCRIPTION =
  'Creates a box for one domain and sensitivity. A restricted box is invisible to every connection that does not name it. Owner only.';

export const RENAME_BOX_DESCRIPTION = 'Changes the display name of a box. The slug never changes. Owner only.';

export const SET_BOX_RESTRICTION_DESCRIPTION =
  'Restricts a box so that only connections naming it and the owner can see it, or lifts the restriction. Takes effect on the next call of every connection. Owner only.';

export const ARCHIVE_BOX_DESCRIPTION =
  'Archives a box: no new writes, and only the owner reads what it holds. Boxes are never deleted. Owner only.';
