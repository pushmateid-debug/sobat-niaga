import React from 'react';
import { useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import ProductDetail from './ProductDetail';

const ProductDetailPage = () => {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();

  const handleBack = () => {
    const from = location.state?.from;
    const safeFrom = typeof from === 'string'
      && from.startsWith('/')
      && !from.startsWith('//')
      && !from.includes('\\')
      ? from
      : '/';
    if (window.history.state?.idx > 0 && location.state?.from) navigate(-1);
    else navigate(safeFrom);
  };

  const returnToHome = (productDetailAction) => {
    navigate('/', { state: { productDetailAction } });
  };

  return (
    <ProductDetail
      product={navigationType === "PUSH" && location.state?.from && String(location.state?.product?.id) === String(id) ? location.state.product : null}
      productId={id}
      onBack={handleBack}
      onRequireLogin={() => navigate('/login?mode=login', {
        state: { from: `${location.pathname}${location.search}` }
      })}
      onGoToCart={() => returnToHome({ type: 'cart' })}
      onVisitStore={(sellerId) => returnToHome({ type: 'store', sellerId })}
      onChatWithProduct={(product) => returnToHome({ type: 'chat', product })}
    />
  );
};

export default ProductDetailPage;
