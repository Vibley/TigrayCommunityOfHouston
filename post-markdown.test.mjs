import test from 'node:test';
import assert from 'node:assert/strict';
import {renderInline} from './post-markdown.mjs';

test('summary alignment survives form line endings on each paragraph',()=>{
  for (const newline of ['\n','\r\n','\r']) {
    for (const first of ['', '{justify} ']) {
      const result=renderInline(first+'Welcome'+newline.repeat(2)+'{justify} **Tickets**');
      assert.equal(result,
        '<span class="inline-paragraph'+(first?' justified':'')+'">Welcome</span>'+
        '<span class="inline-paragraph justified"><strong>Tickets</strong></span>');
    }
  }
});
