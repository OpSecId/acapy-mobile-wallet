import {ApolloProvider} from '@apollo/client/react';
import {BrandProvider, ToastRegion} from '@acapy-mobile-wallet/ui';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {createApolloClient} from './apollo';
import {App} from './App';
import {startInstallWatch} from './install';
import {registerServiceWorker} from './push';
import './index.css';

const client = createApolloClient();
registerServiceWorker();
startInstallWatch(); // before rendering: the browser's install offer comes only once

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ApolloProvider client={client}>
      <BrandProvider>
        <App />
        <ToastRegion />
      </BrandProvider>
    </ApolloProvider>
  </StrictMode>
);
