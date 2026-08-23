import type { NextConfig } from 'next';
import withSerwistInit from '@serwist/next';

const withSerwist = withSerwistInit({
  swUrl: 'sw.js',
  swSrc: 'src/app/sw.ts',
  swDest: 'public/sw.js',
  disable: process.env.NODE_ENV === 'development',
});

const nextConfig: NextConfig = {
  transpilePackages: ['@trs/shared', '@trs/engine', '@trs/renderer'],
  serverExternalPackages: ['@node-rs/argon2'],
};

export default withSerwist(nextConfig);
