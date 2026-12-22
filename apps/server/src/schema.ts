import SchemaBuilder from '@pothos/core';
import {GraphQLError} from 'graphql';
import {randomUUID} from 'node:crypto';
import type {EventBus, TestEvent} from './events';

export interface Context {
  events: EventBus;
}

interface Status {
  name: string;
  version: string;
  time: Date;
}

const builder = new SchemaBuilder<{
  Context: Context;
  DefaultFieldNullability: false;
  Scalars: {DateTime: {Input: Date; Output: Date}};
}>({defaultFieldNullability: false});

builder.scalarType('DateTime', {
  description: 'An ISO 8601 date and time, in UTC.',
  serialize: value => value.toISOString(),
  parseValue: value => {
    const date = new Date(String(value));
    if(Number.isNaN(date.getTime())) {
      throw new TypeError('Invalid DateTime.');
    }
    return date;
  }
});

const StatusRef = builder.objectRef<Status>('Status').implement({
  description: 'Basic information about the running server.',
  fields: t => ({
    name: t.exposeString('name'),
    version: t.exposeString('version'),
    time: t.expose('time', {type: 'DateTime'})
  })
});

const TestEventRef = builder.objectRef<TestEvent>('TestEvent').implement({
  description: 'A test event, sent through the same path that ACA-Py webhook events will use.',
  fields: t => ({
    id: t.exposeID('id'),
    message: t.exposeString('message'),
    createdAt: t.expose('createdAt', {type: 'DateTime'})
  })
});

builder.queryType({
  fields: t => ({
    status: t.field({
      type: StatusRef,
      resolve: () => ({name: 'ACA-Py Cloud Wallet', version: '0.0.0', time: new Date()})
    })
  })
});

builder.mutationType({
  fields: t => ({
    sendTestEvent: t.field({
      type: TestEventRef,
      args: {message: t.arg.string({required: true})},
      resolve: (_root, {message}, {events}) => {
        if(message.length === 0 || message.length > 200) {
          throw new GraphQLError('The message must be 1 to 200 characters.', {
            extensions: {code: 'BAD_USER_INPUT'}
          });
        }
        const event: TestEvent = {id: randomUUID(), message, createdAt: new Date()};
        events.publish('test-event', event);
        return event;
      }
    })
  })
});

builder.subscriptionType({
  fields: t => ({
    events: t.field({
      type: TestEventRef,
      subscribe: (_root, _args, {events}) => events.subscribe('test-event'),
      resolve: event => event
    })
  })
});

export const schema = builder.toSchema();
