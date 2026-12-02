-- Alert evaluation reads only payload-free Proof Pack metadata.
GRANT SELECT ON control.proofs TO {{alerts}};
